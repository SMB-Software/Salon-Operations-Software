import { Injectable, NotFoundException } from '@nestjs/common';
import { RequestContext } from '../../common/context/request-context.js';
import { PrismaService } from '../../database/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { CustomersService } from './customers.service.js';
import { toCustomerNoteDto } from './customers.mapper.js';
import type { CreateNoteDto, CustomerNoteResponseDto, UpdateNoteDto } from './dto/customer.dto.js';

/**
 * Free-text notes on a client (treatment notes, preferences). Pinned notes
 * come first. Note bodies are personal data, so audit entries record that a
 * note changed, not what it says.
 */
@Injectable()
export class CustomerNotesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly customers: CustomersService,
    private readonly audit: AuditService,
  ) {}

  list(customerId: string): Promise<CustomerNoteResponseDto[]> {
    return this.prisma.withCurrentTenant(async (tx) => {
      await this.customers.find(tx, customerId);
      const notes = await tx.customerNote.findMany({
        where: { tenantId: RequestContext.requireTenantId(), customerId },
        orderBy: [{ pinned: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
        take: 200,
      });
      return notes.map(toCustomerNoteDto);
    });
  }

  create(customerId: string, dto: CreateNoteDto): Promise<CustomerNoteResponseDto> {
    return this.prisma.withCurrentTenant(async (tx) => {
      await this.customers.find(tx, customerId);
      const principal = RequestContext.requirePrincipal();
      const note = await tx.customerNote.create({
        data: {
          tenantId: RequestContext.requireTenantId(),
          customerId,
          body: dto.body,
          pinned: dto.pinned ?? false,
          authorUserId: principal.userId,
          authorName: principal.fullName,
        },
      });
      await this.audit.record(tx, {
        action: 'customer.note-added',
        entityType: 'customer',
        entityId: customerId,
        metadata: { noteId: note.id },
      });
      return toCustomerNoteDto(note);
    });
  }

  update(customerId: string, noteId: string, dto: UpdateNoteDto): Promise<CustomerNoteResponseDto> {
    return this.prisma.withCurrentTenant(async (tx) => {
      await this.find(tx, customerId, noteId);
      const note = await tx.customerNote.update({ where: { id: noteId }, data: dto });
      await this.audit.record(tx, {
        action: 'customer.note-updated',
        entityType: 'customer',
        entityId: customerId,
        metadata: { noteId, pinned: note.pinned },
      });
      return toCustomerNoteDto(note);
    });
  }

  remove(customerId: string, noteId: string): Promise<void> {
    return this.prisma.withCurrentTenant(async (tx) => {
      await this.find(tx, customerId, noteId);
      await tx.customerNote.delete({ where: { id: noteId } });
      await this.audit.record(tx, {
        action: 'customer.note-deleted',
        entityType: 'customer',
        entityId: customerId,
        metadata: { noteId },
      });
    });
  }

  private async find(
    tx: Parameters<CustomersService['find']>[0],
    customerId: string,
    noteId: string,
  ) {
    await this.customers.find(tx, customerId);
    const note = await tx.customerNote.findFirst({
      where: { id: noteId, customerId, tenantId: RequestContext.requireTenantId() },
    });
    if (!note) throw new NotFoundException('Note not found');
    return note;
  }
}
