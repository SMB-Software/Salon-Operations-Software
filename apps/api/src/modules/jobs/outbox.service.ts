import { Injectable } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client.js';
import type { JobData } from './job-queue.js';

type Tx = Prisma.TransactionClient;

export interface OutboxEventInput {
  /** `<aggregate>.<event>`, e.g. "appointment.booked". */
  type: string;
  tenantId: string;
  aggregateId?: string | null;
  payload: JobData;
  /** Relay no earlier than this. */
  availableAt?: Date;
}

/** What a subscriber receives. */
export interface OutboxDelivery {
  eventId: string;
  tenantId: string;
  type: string;
  payload: JobData;
  occurredAt: string;
}

export type OutboxSubscriber = (event: OutboxDelivery) => Promise<void>;

/**
 * The transactional outbox (ADR-022). `publish()` takes the caller's
 * transaction, so the event commits or rolls back with the change it
 * announces: a booking can never be saved without its event, nor an event
 * relayed for a booking that was rolled back. The relay delivers each event
 * to each subscriber at least once, as its own job; subscribers are
 * idempotent (notifications use dedupe keys).
 *
 * Global, like the audit log: any module may publish. Subscribers register at
 * start-up (`subscribe`), so publishers never depend on them.
 */
@Injectable()
export class OutboxService {
  private readonly subscribers = new Map<string, Map<string, OutboxSubscriber>>();

  async publish(tx: Tx, event: OutboxEventInput): Promise<void> {
    await tx.outboxEvent.create({
      data: {
        tenantId: event.tenantId,
        type: event.type,
        aggregateId: event.aggregateId ?? null,
        payload: event.payload as Prisma.InputJsonValue,
        ...(event.availableAt ? { availableAt: event.availableAt } : {}),
      },
    });
  }

  /** `name` identifies the subscriber in job ids: keep it stable. */
  subscribe(type: string, name: string, subscriber: OutboxSubscriber): void {
    const forType = this.subscribers.get(type) ?? new Map<string, OutboxSubscriber>();
    forType.set(name, subscriber);
    this.subscribers.set(type, forType);
  }

  /** Names of the subscribers of `type` (the relay fans out to each). */
  subscribersOf(type: string): string[] {
    return [...(this.subscribers.get(type)?.keys() ?? [])];
  }

  subscriber(type: string, name: string): OutboxSubscriber | undefined {
    return this.subscribers.get(type)?.get(name);
  }
}
