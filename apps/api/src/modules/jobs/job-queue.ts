import { Logger } from '@nestjs/common';
import { Queue, type Job, UnrecoverableError, Worker } from 'bullmq';
import { Redis } from 'ioredis';

/** Job data: plain JSON (it crosses Redis). */
export type JobData = Record<string, unknown>;

export interface JobContext {
  /** The job's id (its dedupe key when one was given). */
  jobId: string;
  /** 1 on the first run, then 2, 3... on retries. */
  attempt: number;
}

export type JobHandler = (data: JobData, context: JobContext) => Promise<void>;

export interface AddJobOptions {
  /**
   * Dedupe key: while a job with this id is waiting, delayed or recently
   * finished, adding it again does nothing. Use it for anything that may be
   * enqueued twice (the outbox relays at least once).
   */
  jobId?: string;
  /** Run no earlier than this many milliseconds from now. */
  delayMs?: number;
}

/** Thrown by a handler for a failure that retrying cannot fix. */
export class PermanentJobError extends Error {}

/** Attempts per job before it is given up (infrastructure failures: database, Redis). */
export const JOB_ATTEMPTS = 5;
/** First retry delay; doubles each attempt (exponential backoff). */
export const JOB_BACKOFF_MS = 5_000;

/**
 * Port for background work (ADR-022). Business code adds named jobs and
 * registers handlers; the driver decides where they run:
 *  - bullmq: Redis-backed, consumed by the worker process (and by the API
 *    process only with JOBS_IN_API=true);
 *  - local:  in this process, for development without Redis;
 *  - manual: in this process when a test calls `drain()`.
 */
export interface JobQueue {
  readonly driver: 'bullmq' | 'local' | 'manual';
  add(name: string, data: JobData, options?: AddJobOptions): Promise<void>;
  /** Registers the handler of `name` (in every process; only consumers call it). */
  handle(name: string, handler: JobHandler): void;
  /**
   * A recurring job, once across all workers: every `everyMs`, the job
   * `name` with `data`. `schedulerId` identifies the schedule (re-registering
   * it replaces it).
   */
  every(schedulerId: string, everyMs: number, name: string, data?: JobData): Promise<void>;
  /** Starts consuming jobs and running recurring ones in this process. */
  start(): Promise<void>;
  close(): Promise<void>;
}

export const JOB_QUEUE = Symbol('JOB_QUEUE');

/** BullMQ job ids may not contain ':' (it separates Redis key parts). */
export const safeJobId = (id: string): string => id.replace(/:/g, '_');

// -----------------------------------------------------------------------------
// Local and manual drivers
// -----------------------------------------------------------------------------

interface LocalJob {
  id: string;
  name: string;
  data: JobData;
  runAt: number;
  attempt: number;
}

/**
 * Runs jobs in this process with the same semantics as BullMQ: dedupe by
 * job id, delays, retries with exponential backoff and give-up after
 * JOB_ATTEMPTS. With `auto` it runs them by itself (local driver); without,
 * only when `drain()` is called (manual driver, tests).
 */
export class LocalJobQueue implements JobQueue {
  readonly driver: 'local' | 'manual';
  private readonly logger = new Logger('Jobs');
  private readonly handlers = new Map<string, JobHandler>();
  private readonly pending = new Map<string, LocalJob>();
  private readonly schedules = new Map<string, { everyMs: number; name: string; data: JobData }>();
  private readonly timers = new Set<NodeJS.Timeout>();
  private started = false;
  private sequence = 0;
  /** Ids of jobs that failed for good (tests read them). */
  readonly failed: { name: string; id: string; error: string }[] = [];

  constructor(private readonly auto: boolean) {
    this.driver = auto ? 'local' : 'manual';
  }

  handle(name: string, handler: JobHandler): void {
    this.handlers.set(name, handler);
  }

  add(name: string, data: JobData, options: AddJobOptions = {}): Promise<void> {
    const id = options.jobId ? safeJobId(options.jobId) : `local-${++this.sequence}`;
    if (this.pending.has(id)) return Promise.resolve();
    const job: LocalJob = {
      id,
      name,
      data,
      runAt: Date.now() + (options.delayMs ?? 0),
      attempt: 1,
    };
    this.pending.set(id, job);
    if (this.auto && this.started) this.schedule(job);
    return Promise.resolve();
  }

  every(schedulerId: string, everyMs: number, name: string, data: JobData = {}): Promise<void> {
    this.schedules.set(schedulerId, { everyMs, name, data });
    if (this.auto && this.started) this.startSchedule(schedulerId);
    return Promise.resolve();
  }

  start(): Promise<void> {
    if (!this.auto || this.started) return Promise.resolve();
    this.started = true;
    for (const job of this.pending.values()) this.schedule(job);
    for (const id of this.schedules.keys()) this.startSchedule(id);
    return Promise.resolve();
  }

  close(): Promise<void> {
    for (const timer of this.timers) clearTimeout(timer);
    this.timers.clear();
    this.started = false;
    return Promise.resolve();
  }

  /** Jobs waiting (tests). */
  get size(): number {
    return this.pending.size;
  }

  /** Names of the jobs waiting, in order (tests). */
  waiting(): string[] {
    return [...this.pending.values()].map((j) => j.name);
  }

  /**
   * Runs every job that is due (all of them with `ignoreDelays`), including
   * jobs those jobs add, until none is left or `maxRounds` passes. Retries
   * stay queued for a later drain unless `ignoreDelays` is set.
   */
  async drain(options: { ignoreDelays?: boolean; maxRounds?: number } = {}): Promise<number> {
    let ran = 0;
    for (let round = 0; round < (options.maxRounds ?? 20); round++) {
      const now = Date.now();
      const due = [...this.pending.values()]
        .filter((j) => options.ignoreDelays || j.runAt <= now)
        .sort((a, b) => a.runAt - b.runAt);
      if (!due.length) break;
      for (const job of due) {
        this.pending.delete(job.id);
        await this.run(job);
        ran++;
      }
    }
    return ran;
  }

  /** Runs a recurring job once now (tests). */
  async runScheduled(schedulerId: string): Promise<void> {
    const schedule = this.schedules.get(schedulerId);
    if (!schedule) throw new Error(`No recurring job ${schedulerId}`);
    await this.run({
      id: `${schedulerId}-${++this.sequence}`,
      name: schedule.name,
      data: schedule.data,
      runAt: 0,
      attempt: 1,
    });
  }

  private schedule(job: LocalJob): void {
    const timer = setTimeout(
      () => {
        this.timers.delete(timer);
        if (this.pending.get(job.id) !== job) return;
        this.pending.delete(job.id);
        void this.run(job);
      },
      Math.max(job.runAt - Date.now(), 0),
    );
    timer.unref();
    this.timers.add(timer);
  }

  private startSchedule(schedulerId: string): void {
    const { everyMs, name, data } = this.schedules.get(schedulerId)!;
    const tick = () => {
      void this.run({
        id: `${schedulerId}-${++this.sequence}`,
        name,
        data,
        runAt: 0,
        attempt: 1,
      }).finally(() => {
        if (!this.started) return;
        const timer = setTimeout(() => {
          this.timers.delete(timer);
          tick();
        }, everyMs);
        timer.unref();
        this.timers.add(timer);
      });
    };
    tick();
  }

  private async run(job: LocalJob): Promise<void> {
    const handler = this.handlers.get(job.name);
    if (!handler) {
      this.logger.error(`No handler for job ${job.name}`);
      return;
    }
    try {
      await handler(job.data, { jobId: job.id, attempt: job.attempt });
    } catch (error) {
      const message = (error as Error).message;
      if (error instanceof PermanentJobError || job.attempt >= JOB_ATTEMPTS) {
        this.logger.error(`Job ${job.name} (${job.id}) failed for good: ${message}`);
        this.failed.push({ name: job.name, id: job.id, error: message });
        return;
      }
      this.logger.warn(`Job ${job.name} (${job.id}) failed, will retry: ${message}`);
      const retry: LocalJob = {
        ...job,
        attempt: job.attempt + 1,
        runAt: Date.now() + JOB_BACKOFF_MS * 2 ** (job.attempt - 1),
      };
      this.pending.set(retry.id, retry);
      if (this.auto && this.started) this.schedule(retry);
    }
  }
}

// -----------------------------------------------------------------------------
// BullMQ driver
// -----------------------------------------------------------------------------

const QUEUE_NAME = 'salon';

/**
 * One BullMQ queue for all jobs, dispatched by job name. Completed jobs are
 * kept for a day so their ids keep deduplicating late duplicates (the outbox
 * relays at least once); failed jobs for a week, for inspection.
 */
export class BullMqJobQueue implements JobQueue {
  readonly driver = 'bullmq' as const;
  private readonly logger = new Logger('Jobs');
  private readonly handlers = new Map<string, JobHandler>();
  private readonly connection: Redis;
  private readonly queue: Queue;
  private worker: Worker | null = null;

  constructor(
    private readonly redisUrl: string,
    private readonly concurrency = 10,
  ) {
    // BullMQ needs maxRetriesPerRequest: null on its connections.
    this.connection = new Redis(redisUrl, { maxRetriesPerRequest: null });
    this.queue = new Queue(QUEUE_NAME, {
      connection: this.connection,
      defaultJobOptions: {
        attempts: JOB_ATTEMPTS,
        backoff: { type: 'exponential', delay: JOB_BACKOFF_MS },
        removeOnComplete: { age: 24 * 3600, count: 100_000 },
        removeOnFail: { age: 7 * 24 * 3600 },
      },
    });
  }

  handle(name: string, handler: JobHandler): void {
    this.handlers.set(name, handler);
  }

  async add(name: string, data: JobData, options: AddJobOptions = {}): Promise<void> {
    await this.queue.add(name, data, {
      ...(options.jobId ? { jobId: safeJobId(options.jobId) } : {}),
      ...(options.delayMs ? { delay: options.delayMs } : {}),
    });
  }

  async every(
    schedulerId: string,
    everyMs: number,
    name: string,
    data: JobData = {},
  ): Promise<void> {
    await this.queue.upsertJobScheduler(schedulerId, { every: everyMs }, { name, data });
  }

  start(): Promise<void> {
    if (this.worker) return Promise.resolve();
    this.worker = new Worker(QUEUE_NAME, (job: Job) => this.process(job), {
      connection: new Redis(this.redisUrl, { maxRetriesPerRequest: null }),
      concurrency: this.concurrency,
    });
    this.worker.on('failed', (job, error) => {
      if (!job) return;
      const final = job.attemptsMade >= (job.opts.attempts ?? 1);
      this.logger[final ? 'error' : 'warn'](
        `Job ${job.name} (${job.id}) ${final ? 'failed for good' : 'failed, will retry'}: ${error.message}`,
      );
    });
    return Promise.resolve();
  }

  async close(): Promise<void> {
    await this.worker?.close();
    await this.queue.close();
    this.connection.disconnect();
  }

  private async process(job: Job): Promise<void> {
    const handler = this.handlers.get(job.name);
    if (!handler) throw new UnrecoverableError(`No handler for job ${job.name}`);
    try {
      await handler(job.data as JobData, { jobId: job.id ?? '', attempt: job.attemptsMade + 1 });
    } catch (error) {
      if (error instanceof PermanentJobError) throw new UnrecoverableError(error.message);
      throw error;
    }
  }
}
