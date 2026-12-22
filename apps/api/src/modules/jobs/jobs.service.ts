import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationShutdown,
  type OnModuleInit,
} from '@nestjs/common';
import { AppConfigService } from '../../config/app-config.service.js';
import { JOB_QUEUE, type JobData, type JobQueue, LocalJobQueue } from './job-queue.js';
import { JobsCrossTenant, type PendingOutboxEvent } from './jobs.cross-tenant.js';
import { OutboxService } from './outbox.service.js';

/** Work done for one business on a schedule (reminders, alerts). */
export interface TenantSweep {
  /** Stable, kebab-case: part of job ids. */
  name: string;
  everyMs: number;
  run(tenantId: string, now: Date): Promise<unknown>;
}

/** Work done once for the whole platform on a schedule (pruning, catching lost jobs). */
export interface PlatformTask {
  name: string;
  everyMs: number;
  run(now: Date): Promise<unknown>;
}

const RELAY_BATCH = 100;
/** Relayed outbox events are kept this long, then pruned. */
const OUTBOX_RETENTION_MS = 7 * 24 * 3600_000;

/**
 * The job runner (ADR-022): relays the transactional outbox to the queue,
 * fans each event out to its subscribers, and runs scheduled sweeps for
 * every active business.
 *
 * Modules register sweeps and outbox subscribers at start-up. Nothing runs
 * until `startWorker()`: the worker process calls it (src/worker.ts), and so
 * does the API process when JOBS_IN_API is true (development). Tests use the
 * manual queue and call `runUntilIdle()`.
 */
@Injectable()
export class JobsService implements OnModuleInit, OnApplicationShutdown {
  private readonly logger = new Logger('Jobs');
  private readonly sweeps = new Map<string, TenantSweep>();
  private readonly tasks = new Map<string, PlatformTask>();
  private pollTimer: NodeJS.Timeout | null = null;
  private relaying: Promise<number> | null = null;
  private started = false;

  constructor(
    @Inject(JOB_QUEUE) private readonly queue: JobQueue,
    private readonly outbox: OutboxService,
    private readonly crossTenant: JobsCrossTenant,
    private readonly config: AppConfigService,
  ) {}

  onModuleInit(): void {
    this.queue.handle('outbox.deliver', (data) => this.deliver(data));
    this.queue.handle('sweep.run', (data) => this.fanOutSweep(String(data.name)));
    this.queue.handle('sweep.tenant', async (data) => {
      const sweep = this.sweeps.get(String(data.name));
      if (!sweep) return;
      await sweep.run(String(data.tenantId), new Date(String(data.at)));
    });
    this.queue.handle('task.run', async (data) => {
      await this.tasks.get(String(data.name))?.run(new Date());
    });
    this.registerTask({
      name: 'outbox-prune',
      everyMs: 6 * 3600_000,
      run: async (now) => {
        const removed = await this.crossTenant.pruneOutbox(
          new Date(now.getTime() - OUTBOX_RETENTION_MS),
        );
        if (removed) this.logger.log(`Pruned ${removed} relayed outbox events`);
      },
    });
  }

  async onApplicationShutdown(): Promise<void> {
    if (this.pollTimer) clearInterval(this.pollTimer);
    this.pollTimer = null;
    await this.relaying?.catch(() => 0);
    await this.queue.close();
  }

  /** The queue, for modules that enqueue their own jobs. */
  get jobs(): JobQueue {
    return this.queue;
  }

  registerSweep(sweep: TenantSweep): void {
    this.sweeps.set(sweep.name, sweep);
  }

  registerTask(task: PlatformTask): void {
    this.tasks.set(task.name, task);
  }

  /** Starts consuming jobs, the schedules and the outbox relay in this process. */
  async startWorker(): Promise<void> {
    if (this.started) return;
    this.started = true;
    await this.schedule();
    await this.queue.start();
    const every = this.config.get('OUTBOX_POLL_INTERVAL_MS');
    this.pollTimer = setInterval(() => void this.relayOutbox(), every);
    this.pollTimer.unref();
    this.logger.log(
      `Jobs running (${this.queue.driver}): ${this.sweeps.size} sweeps, ${this.tasks.size} tasks, outbox every ${every} ms`,
    );
  }

  /**
   * Relays one batch of due outbox events (several, back to back, until the
   * outbox is empty). Calls never overlap within a process.
   */
  relayOutbox(): Promise<number> {
    if (this.relaying) return this.relaying;
    this.relaying = (async () => {
      let total = 0;
      try {
        for (;;) {
          const n = await this.crossTenant.relayOutbox(RELAY_BATCH, (events) =>
            this.enqueue(events),
          );
          total += n;
          if (n < RELAY_BATCH) break;
        }
      } catch (error) {
        this.logger.error(`Outbox relay failed: ${(error as Error).message}`);
      } finally {
        this.relaying = null;
      }
      return total;
    })();
    return this.relaying;
  }

  /**
   * Tests and the manual driver: relays the outbox and runs queued jobs until
   * nothing is left (jobs may publish events and add jobs).
   */
  async runUntilIdle(options: { ignoreDelays?: boolean } = {}): Promise<void> {
    if (!(this.queue instanceof LocalJobQueue)) {
      throw new Error('runUntilIdle() needs the local or manual queue');
    }
    for (let round = 0; round < 20; round++) {
      const relayed = await this.relayOutbox();
      const ran = await this.queue.drain(options);
      if (!relayed && !ran) return;
    }
  }

  /** Runs one sweep now for one business (tests, and the "run now" of an admin tool). */
  async runSweep(name: string, tenantId: string, now = new Date()): Promise<void> {
    const sweep = this.sweeps.get(name);
    if (!sweep) throw new Error(`No sweep ${name}`);
    await sweep.run(tenantId, now);
  }

  async runTask(name: string, now = new Date()): Promise<void> {
    const task = this.tasks.get(name);
    if (!task) throw new Error(`No task ${name}`);
    await task.run(now);
  }

  // ---------------------------------------------------------------------------

  /** One recurring job per sweep and per task (upserted: restarts don't duplicate them). */
  private async schedule(): Promise<void> {
    for (const sweep of this.sweeps.values()) {
      await this.queue.every(`sweep-${sweep.name}`, sweep.everyMs, 'sweep.run', {
        name: sweep.name,
      });
    }
    for (const task of this.tasks.values()) {
      await this.queue.every(`task-${task.name}`, task.everyMs, 'task.run', { name: task.name });
    }
  }

  /** One job per subscriber of each event; the event is dispatched once all are queued. */
  private async enqueue(
    events: PendingOutboxEvent[],
  ): Promise<{ dispatched: string[]; failed: Map<string, string> }> {
    const dispatched: string[] = [];
    const failed = new Map<string, string>();
    for (const event of events) {
      try {
        for (const subscriber of this.outbox.subscribersOf(event.type)) {
          await this.queue.add(
            'outbox.deliver',
            {
              eventId: event.id,
              tenantId: event.tenantId,
              type: event.type,
              subscriber,
              payload: event.payload,
              occurredAt: event.createdAt.toISOString(),
            },
            { jobId: `outbox:${event.id}:${subscriber}` },
          );
        }
        dispatched.push(event.id);
      } catch (error) {
        failed.set(event.id, (error as Error).message);
      }
    }
    return { dispatched, failed };
  }

  private async deliver(data: JobData): Promise<void> {
    const subscriber = this.outbox.subscriber(String(data.type), String(data.subscriber));
    if (!subscriber) return; // unsubscribed since: nothing to do
    await subscriber({
      eventId: String(data.eventId),
      tenantId: String(data.tenantId),
      type: String(data.type),
      payload: data.payload as JobData,
      occurredAt: String(data.occurredAt),
    });
  }

  private async fanOutSweep(name: string): Promise<void> {
    const sweep = this.sweeps.get(name);
    if (!sweep) return;
    const now = new Date();
    // Same bucket = same run: a scheduler firing twice adds each job once.
    const bucket = Math.floor(now.getTime() / sweep.everyMs);
    for (const tenantId of await this.crossTenant.activeTenantIds()) {
      await this.queue.add(
        'sweep.tenant',
        { name, tenantId, at: now.toISOString() },
        { jobId: `sweep:${name}:${tenantId}:${bucket}` },
      );
    }
  }
}
