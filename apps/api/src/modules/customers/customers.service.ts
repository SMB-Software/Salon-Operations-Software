import { Injectable, NotFoundException } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import {
  CHANNEL_CONSENT_KEY,
  type ChannelConsent,
  type MessageChannel,
  normalizePhone,
  phoneSearchDigits,
} from '@salon/shared';
import { RequestContext } from '../../common/context/request-context.js';
import { PaginatedResult } from '../../common/dto/pagination.dto.js';
import { businessRule } from '../../common/errors/reasoned.exception.js';
import { ValidationFailedException } from '../../common/validation/validation.js';
import { dateColumn } from '../../common/validation/operations.validators.js';
import { PrismaService } from '../../database/prisma.service.js';
import type { Customer, Prisma } from '../../generated/prisma/client.js';
import { diffSnapshots } from '../audit/audit-snapshot.js';
import { AuditService } from '../audit/audit.service.js';
import { toCustomerDto } from './customers.mapper.js';
import { CUSTOMER_EVENTS, type CustomerMergedEvent } from './customers.events.js';
import type {
  CreateCustomerDto,
  CustomerResponseDto,
  ListCustomersQuery,
  UpdateCustomerDto,
} from './dto/customer.dto.js';

type Tx = Prisma.TransactionClient;

/**
 * Lets modules that reference customers (appointments, later invoices and
 * packages) move their rows when two profiles are merged, inside the merge
 * transaction, without this module depending on them.
 */
export interface CustomerMergeParticipant {
  /** Re-points rows from `sourceId` to `targetId`; returns how many moved. */
  reassignCustomer(tx: Tx, tenantId: string, sourceId: string, targetId: string): Promise<number>;
}

/** A client as the notifications module sees them. */
export interface MessagingProfile {
  id: string;
  fullName: string;
  phone: string | null;
  email: string | null;
  preferredLocale: string | null;
  deleted: boolean;
  marketing: ChannelConsent;
  reminders: ChannelConsent;
}

/** Who a client said they were on the public booking page (Phase 9). */
export interface SelfIdentifiedClient {
  fullName: string;
  /** As typed; normalised to E.164 for the business's country. */
  phone: string;
  email: string | null;
  /** Consent given on the form: added to a profile, never taken away. */
  reminders: ChannelConsent;
  marketing: ChannelConsent;
  preferredLocale: string | null;
}

const sameName = (a: string, b: string) =>
  a.trim().replace(/\s+/g, ' ').toLowerCase() === b.trim().replace(/\s+/g, ' ').toLowerCase();

/** Fields copied from the duplicate when the kept profile has no value. */
const FILLABLE = [
  'phone',
  'email',
  'gender',
  'dateOfBirth',
  'addressLine1',
  'city',
  'preferredLocale',
] as const;

const PHONE_MESSAGE = 'Enter a valid phone number, e.g. 077 123 4567 or +94771234567';

/**
 * Clients of the active business (BR-O1): profiles, marketing consent (G-7)
 * and merging duplicates (G-13).
 *
 * Phone numbers are stored in E.164 and typed in any common format, read in
 * the business's country. Several clients may share a number (families), so
 * the front desk searches by number and picks, rather than the database
 * refusing duplicates; duplicates that do happen are merged.
 */
@Injectable()
export class CustomersService {
  private readonly participants = new Map<string, CustomerMergeParticipant>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly events: EventEmitter2,
  ) {}

  registerMergeParticipant(name: string, participant: CustomerMergeParticipant): void {
    this.participants.set(name, participant);
  }

  list(query: ListCustomersQuery): Promise<PaginatedResult<CustomerResponseDto>> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const where: Prisma.CustomerWhereInput = {
        ...this.searchWhere(query.search),
        ...(query.createdFrom ? { createdAt: { gte: new Date(query.createdFrom) } } : {}),
      };
      const rows = await tx.customer.findMany({
        where,
        orderBy: [{ [query.sort]: query.order }, { id: 'asc' }],
        skip: query.skip,
        take: query.pageSize,
      });
      const total = await tx.customer.count({ where });
      return PaginatedResult.of(rows.map(toCustomerDto), total, query);
    });
  }

  get(id: string): Promise<CustomerResponseDto> {
    return this.prisma.withCurrentTenant(async (tx) => toCustomerDto(await this.find(tx, id)));
  }

  create(dto: CreateCustomerDto): Promise<CustomerResponseDto> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const { consent, reminders, dateOfBirth, phone, ...fields } = dto;
      const customer = await tx.customer.create({
        data: {
          ...fields,
          tenantId: RequestContext.requireTenantId(),
          phone: this.normalise(phone),
          dateOfBirth: dateOfBirth ? dateColumn(dateOfBirth) : null,
          createdById: RequestContext.requirePrincipal().userId,
          ...(consent
            ? {
                marketingSms: consent.sms,
                marketingWhatsapp: consent.whatsapp,
                marketingEmail: consent.email,
                consentUpdatedAt: new Date(),
              }
            : {}),
          ...(reminders
            ? {
                remindersSms: reminders.sms,
                remindersWhatsapp: reminders.whatsapp,
                remindersEmail: reminders.email,
                consentUpdatedAt: new Date(),
              }
            : {}),
        },
      });
      await this.audit.record(tx, {
        action: 'customer.created',
        entityType: 'customer',
        entityId: customer.id,
        after: {
          fullName: customer.fullName,
          phone: customer.phone,
          consent: consent ?? null,
          reminders: reminders ?? null,
        },
      });
      return toCustomerDto(customer);
    });
  }

  update(id: string, dto: UpdateCustomerDto): Promise<CustomerResponseDto> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const before = await this.find(tx, id);
      const { consent, reminders, dateOfBirth, phone, ...fields } = dto;
      const data: Prisma.CustomerUpdateInput = {
        ...fields,
        ...(phone !== undefined ? { phone: this.normalise(phone) } : {}),
        ...(dateOfBirth !== undefined
          ? { dateOfBirth: dateOfBirth ? dateColumn(dateOfBirth) : null }
          : {}),
      };
      const consentChanged =
        consent &&
        (consent.sms !== before.marketingSms ||
          consent.whatsapp !== before.marketingWhatsapp ||
          consent.email !== before.marketingEmail);
      if (consentChanged) {
        Object.assign(data, {
          marketingSms: consent.sms,
          marketingWhatsapp: consent.whatsapp,
          marketingEmail: consent.email,
          consentUpdatedAt: new Date(),
        });
      }
      const remindersChanged =
        reminders &&
        (reminders.sms !== before.remindersSms ||
          reminders.whatsapp !== before.remindersWhatsapp ||
          reminders.email !== before.remindersEmail);
      if (remindersChanged) {
        Object.assign(data, {
          remindersSms: reminders.sms,
          remindersWhatsapp: reminders.whatsapp,
          remindersEmail: reminders.email,
          consentUpdatedAt: new Date(),
        });
      }
      const updated = await tx.customer.update({ where: { id }, data });

      const diff = diffSnapshots(before, {
        ...fields,
        ...(phone !== undefined ? { phone: updated.phone } : {}),
        ...(dateOfBirth !== undefined ? { dateOfBirth: updated.dateOfBirth } : {}),
      });
      if (diff) {
        await this.audit.record(tx, {
          action: 'customer.updated',
          entityType: 'customer',
          entityId: id,
          ...diff,
        });
      }
      if (consentChanged) {
        // Kept as its own entry: the consent trail matters for PDPA requests.
        await this.audit.record(tx, {
          action: 'customer.consent-changed',
          entityType: 'customer',
          entityId: id,
          before: {
            sms: before.marketingSms,
            whatsapp: before.marketingWhatsapp,
            email: before.marketingEmail,
          },
          after: { ...consent },
        });
      }
      if (remindersChanged) {
        await this.audit.record(tx, {
          action: 'customer.consent-changed',
          entityType: 'customer',
          entityId: id,
          before: {
            reminders: {
              sms: before.remindersSms,
              whatsapp: before.remindersWhatsapp,
              email: before.remindersEmail,
            },
          },
          after: { reminders: { ...reminders } },
        });
      }
      return toCustomerDto(updated);
    });
  }

  /** Soft delete. Past appointments keep pointing at the (hidden) profile. */
  remove(id: string): Promise<void> {
    return this.prisma.withCurrentTenant(async (tx) => {
      const customer = await this.find(tx, id);
      await tx.customer.update({ where: { id }, data: { deletedAt: new Date() } });
      await this.audit.record(tx, {
        action: 'customer.deleted',
        entityType: 'customer',
        entityId: id,
        before: { fullName: customer.fullName, phone: customer.phone },
      });
    });
  }

  /**
   * Folds `sourceId` into `targetId` (G-13): the kept profile takes any value
   * it lacks from the duplicate, the more recently recorded marketing consent,
   * both sets of allergies, all notes and (through participants) all
   * appointments. The duplicate is soft-deleted with merged_into_id set.
   */
  async merge(targetId: string, sourceId: string): Promise<CustomerResponseDto> {
    if (targetId === sourceId) {
      throw businessRule('SAME_CUSTOMER', 'Choose two different clients to merge');
    }
    const tenantId = RequestContext.requireTenantId();
    const result = await this.prisma.withCurrentTenant(async (tx) => {
      // Lock both rows in a fixed order so concurrent merges can't deadlock
      // or merge a profile that is being merged elsewhere.
      const [first, second] = [targetId, sourceId].sort();
      await tx.$queryRaw`SELECT id FROM customers
        WHERE tenant_id = ${tenantId}::uuid AND id IN (${first}::uuid, ${second}::uuid)
        ORDER BY id FOR UPDATE`;
      const target = await this.find(tx, targetId);
      const source = await this.find(tx, sourceId);

      const filled: Record<string, unknown> = {};
      for (const field of FILLABLE) {
        if (target[field] === null && source[field] !== null) filled[field] = source[field];
      }
      const allergies = [target.allergies, source.allergies]
        .filter((a): a is string => Boolean(a?.trim()))
        .filter((a, i, all) => all.indexOf(a) === i)
        .join('\n')
        .slice(0, 1000);
      if (allergies && allergies !== target.allergies) filled.allergies = allergies;
      const sourceConsentIsNewer =
        source.consentUpdatedAt &&
        (!target.consentUpdatedAt || source.consentUpdatedAt > target.consentUpdatedAt);
      if (sourceConsentIsNewer) {
        Object.assign(filled, {
          marketingSms: source.marketingSms,
          marketingWhatsapp: source.marketingWhatsapp,
          marketingEmail: source.marketingEmail,
          remindersSms: source.remindersSms,
          remindersWhatsapp: source.remindersWhatsapp,
          remindersEmail: source.remindersEmail,
          consentUpdatedAt: source.consentUpdatedAt,
        });
      }

      const moved: Record<string, number> = {
        notes: (
          await tx.customerNote.updateMany({
            where: { tenantId, customerId: sourceId },
            data: { customerId: targetId },
          })
        ).count,
      };
      for (const [name, participant] of this.participants) {
        moved[name] = await participant.reassignCustomer(tx, tenantId, sourceId, targetId);
      }
      await tx.customer.update({
        where: { id: sourceId },
        data: { deletedAt: new Date(), mergedIntoId: targetId },
      });
      const updated = await tx.customer.update({ where: { id: targetId }, data: filled });

      await this.audit.record(tx, {
        action: 'customer.merged',
        entityType: 'customer',
        entityId: targetId,
        before: { duplicate: { id: source.id, fullName: source.fullName, phone: source.phone } },
        after: Object.keys(filled).length ? filled : null,
        metadata: { sourceId, moved },
      });
      return toCustomerDto(updated);
    });
    this.events.emit(CUSTOMER_EVENTS.merged, {
      tenantId,
      targetId,
      sourceId,
    } satisfies CustomerMergedEvent);
    return result;
  }

  /**
   * A live client of the current tenant, for other modules (booking).
   * 422 UNKNOWN_CUSTOMER when it doesn't exist, was deleted or merged.
   */
  async requireActive(tx: Tx, id: string): Promise<Customer> {
    const customer = await tx.customer.findFirst({
      where: { id, tenantId: RequestContext.requireTenantId(), deletedAt: null },
    });
    if (!customer) throw businessRule('UNKNOWN_CUSTOMER', 'This client does not exist');
    return customer;
  }

  /** 404 for unknown, deleted, merged and other-tenant clients alike. */
  async find(tx: Tx, id: string): Promise<Customer> {
    const customer = await tx.customer.findFirst({
      where: { id, tenantId: RequestContext.requireTenantId(), deletedAt: null },
    });
    if (!customer) throw new NotFoundException('Client not found');
    return customer;
  }

  // ---------------------------------------------------------------------------
  // Messaging (Phase 8): called by notifications, also from background jobs
  // (no request principal), so the tenant is passed in.
  // ---------------------------------------------------------------------------

  /** What a message to this client needs: addresses, language and consent. Null if unknown. */
  async messagingProfile(
    tx: Tx,
    tenantId: string,
    customerId: string,
  ): Promise<MessagingProfile | null> {
    const c = await tx.customer.findFirst({ where: { tenantId, id: customerId } });
    if (!c) return null;
    return {
      id: c.id,
      fullName: c.fullName,
      phone: c.phone,
      email: c.email,
      preferredLocale: c.preferredLocale,
      deleted: c.deletedAt !== null,
      marketing: { sms: c.marketingSms, whatsapp: c.marketingWhatsapp, email: c.marketingEmail },
      reminders: { sms: c.remindersSms, whatsapp: c.remindersWhatsapp, email: c.remindersEmail },
    };
  }

  /**
   * The client asked to stop marketing on `channel` (a STOP reply or the
   * unsubscribe link). Recorded like any consent change, with its source;
   * false when consent was already off.
   */
  async withdrawMarketingConsent(
    tx: Tx,
    tenantId: string,
    customerId: string,
    channel: MessageChannel,
    source: 'reply' | 'unsubscribe-link',
  ): Promise<boolean> {
    const before = await tx.customer.findFirst({ where: { tenantId, id: customerId } });
    if (!before) return false;
    const key = CHANNEL_CONSENT_KEY[channel];
    const column = {
      sms: 'marketingSms',
      whatsapp: 'marketingWhatsapp',
      email: 'marketingEmail',
    } as const satisfies Record<keyof ChannelConsent, keyof Customer>;
    if (!before[column[key]]) return false;
    await tx.customer.update({
      where: { id: customerId },
      data: { [column[key]]: false, consentUpdatedAt: new Date() },
    });
    await this.audit.record(tx, {
      action: 'customer.consent-changed',
      entityType: 'customer',
      entityId: customerId,
      tenantId,
      actor: null,
      before: { [key]: true },
      after: { [key]: false },
      metadata: { source, channel },
    });
    return true;
  }

  // ---------------------------------------------------------------------------
  // Online booking (Phase 9): the client identifies themselves, unauthenticated
  // ---------------------------------------------------------------------------

  /**
   * The profile of a client who booked on the public page: the live profile
   * with the same phone number and name, or a new one. Phone numbers are
   * shared in families, so a number alone never picks a profile, and nothing
   * about an existing profile is shown to the client. Consent ticked on the
   * form is added (it is the client's own request); consent is never taken
   * away from here, and an email is filled in only when the profile has none.
   * 422 INVALID_PHONE for a number that isn't one.
   */
  async identifyOnlineClient(
    tx: Tx,
    client: SelfIdentifiedClient,
  ): Promise<{ customer: Customer; created: boolean }> {
    const tenantId = RequestContext.requireTenantId();
    const phone = normalizePhone(client.phone, RequestContext.requireTenantRegion().countryCode);
    if (!phone) throw businessRule('INVALID_PHONE', 'Enter a valid mobile number');
    const email = client.email?.trim().toLowerCase() || null;
    const candidates = await tx.customer.findMany({
      where: { tenantId, phone, deletedAt: null },
      orderBy: { createdAt: 'asc' },
    });
    const match = candidates.find((c) => sameName(c.fullName, client.fullName));
    const consent = {
      remindersSms: client.reminders.sms,
      remindersWhatsapp: client.reminders.whatsapp,
      remindersEmail: client.reminders.email && Boolean(email),
      marketingSms: client.marketing.sms,
      marketingWhatsapp: client.marketing.whatsapp,
      marketingEmail: client.marketing.email && Boolean(email),
    };
    const anyConsent = Object.values(consent).some(Boolean);

    if (!match) {
      const customer = await tx.customer.create({
        data: {
          tenantId,
          fullName: client.fullName.trim().replace(/\s+/g, ' '),
          phone,
          email,
          preferredLocale: client.preferredLocale,
          ...consent,
          consentUpdatedAt: anyConsent ? new Date() : null,
          createdById: null,
        },
      });
      await this.audit.record(tx, {
        action: 'customer.created',
        entityType: 'customer',
        entityId: customer.id,
        after: { fullName: customer.fullName, phone: customer.phone, ...consent },
        metadata: { source: 'online-booking' },
      });
      return { customer, created: true };
    }

    // Only switch on what the client ticked and the profile doesn't have yet.
    const added = Object.fromEntries(
      Object.entries(consent).filter(([key, on]) => on && !match[key as keyof typeof consent]),
    ) as Partial<typeof consent>;
    const fillEmail = email && !match.email ? { email } : {};
    if (!Object.keys(added).length && !Object.keys(fillEmail).length) {
      return { customer: match, created: false };
    }
    const customer = await tx.customer.update({
      where: { id: match.id },
      data: {
        ...added,
        ...fillEmail,
        ...(Object.keys(added).length ? { consentUpdatedAt: new Date() } : {}),
      },
    });
    await this.audit.record(tx, {
      action: Object.keys(added).length ? 'customer.consent-changed' : 'customer.updated',
      entityType: 'customer',
      entityId: match.id,
      before: {
        ...Object.fromEntries(Object.keys(added).map((k) => [k, false])),
        ...(fillEmail.email ? { email: null } : {}),
      },
      after: { ...added, ...fillEmail },
      metadata: { source: 'online-booking' },
    });
    return { customer, created: false };
  }

  /** Name, email or phone. Phone matches ignore formatting and the trunk "0". */
  private searchWhere(search: string | undefined): Prisma.CustomerWhereInput {
    const base: Prisma.CustomerWhereInput = {
      tenantId: RequestContext.requireTenantId(),
      deletedAt: null,
    };
    const term = search?.trim();
    if (!term) return base;
    const digits = phoneSearchDigits(term, RequestContext.requireTenantRegion().countryCode);
    return {
      ...base,
      OR: [
        { fullName: { contains: term, mode: 'insensitive' } },
        { email: { contains: term.toLowerCase() } },
        ...(digits ? [{ phone: { contains: digits } }] : []),
      ],
    };
  }

  private normalise(phone: string | null | undefined): string | null {
    if (!phone) return null;
    const e164 = normalizePhone(phone, RequestContext.requireTenantRegion().countryCode);
    if (!e164) throw new ValidationFailedException({ phone: [PHONE_MESSAGE] });
    return e164;
  }
}
