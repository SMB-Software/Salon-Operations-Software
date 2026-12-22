import { Injectable } from '@nestjs/common';
import type { MessageChannel } from '@salon/shared';
import { SystemPrismaService } from '../../database/system-prisma.service.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface MessageRef {
  id: string;
  tenantId: string;
}

/**
 * Cross-business lookups for messages (ADR-022), on the system connection.
 * Webhooks arrive without a business (one WhatsApp number and one SMS sender
 * serve the whole platform), and the recovery task looks for messages whose
 * job was lost. salon_system may read only a few columns of notifications
 * (Phase 8 migration); every change then happens in the business's own
 * context through PrismaService.withTenant().
 */
@Injectable()
export class NotificationsCrossTenant {
  constructor(private readonly system: SystemPrismaService) {}

  /** A message by our id (WhatsApp echoes it back) or by the provider's id. */
  async findByReference(reference: string, provider?: string): Promise<MessageRef | null> {
    if (UUID.test(reference)) {
      const [row] = await this.system.$queryRaw<{ id: string; tenant_id: string }[]>`
        SELECT id, tenant_id FROM notifications WHERE id = ${reference}::uuid`;
      if (row) return { id: row.id, tenantId: row.tenant_id };
    }
    if (!provider) return null;
    const [row] = await this.system.$queryRaw<{ id: string; tenant_id: string }[]>`
      SELECT id, tenant_id FROM notifications
       WHERE provider = ${provider} AND provider_message_id = ${reference}
       ORDER BY created_at DESC LIMIT 1`;
    return row ? { id: row.id, tenantId: row.tenant_id } : null;
  }

  /**
   * Clients who were sent marketing on `channel` at `phone` lately: a STOP
   * reply from that number withdraws their marketing consent, in each
   * business that messaged them.
   */
  async marketingRecipients(
    phone: string,
    channel: MessageChannel,
    sinceDays = 180,
  ): Promise<{ tenantId: string; customerId: string }[]> {
    const rows = await this.system.$queryRaw<{ tenant_id: string; customer_id: string }[]>`
      SELECT DISTINCT tenant_id, customer_id FROM notifications
       WHERE recipient = ${phone} AND channel::text = ${channel} AND purpose = 'MARKETING'
         AND customer_id IS NOT NULL
         AND created_at >= now() - make_interval(days => ${sinceDays}::int)
       LIMIT 100`;
    return rows.map((r) => ({ tenantId: r.tenant_id, customerId: r.customer_id }));
  }

  /** PENDING messages that are due and untouched for a while: their job was probably lost. */
  async stalePending(limit = 500): Promise<MessageRef[]> {
    const rows = await this.system.$queryRaw<{ id: string; tenant_id: string }[]>`
      SELECT id, tenant_id FROM notifications
       WHERE status = 'PENDING' AND send_after <= now() - interval '1 minute'
         AND updated_at <= now() - interval '2 minutes'
       ORDER BY send_after LIMIT ${limit}`;
    return rows.map((r) => ({ id: r.id, tenantId: r.tenant_id }));
  }

  /** Messages stuck in SENDING: the worker stopped while calling the provider. */
  async staleSending(olderThanMinutes = 10, limit = 500): Promise<MessageRef[]> {
    const rows = await this.system.$queryRaw<{ id: string; tenant_id: string }[]>`
      SELECT id, tenant_id FROM notifications
       WHERE status = 'SENDING'
         AND sending_since <= now() - make_interval(mins => ${olderThanMinutes}::int)
       ORDER BY sending_since LIMIT ${limit}`;
    return rows.map((r) => ({ id: r.id, tenantId: r.tenant_id }));
  }
}
