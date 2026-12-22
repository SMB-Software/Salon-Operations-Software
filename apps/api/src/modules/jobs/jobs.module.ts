import { Global, Module } from '@nestjs/common';
import { AppConfigService } from '../../config/app-config.service.js';
import { BullMqJobQueue, JOB_QUEUE, type JobQueue, LocalJobQueue } from './job-queue.js';
import { JobsCrossTenant } from './jobs.cross-tenant.js';
import { JobsService } from './jobs.service.js';
import { OutboxService } from './outbox.service.js';

/**
 * Background work (Phase 8, ADR-022): the job queue port (JOB_QUEUE_DRIVER =
 * bullmq | local | manual), the transactional outbox and scheduled sweeps.
 * Global, like the audit log: any module publishes outbox events in its own
 * transaction, and modules that react register subscribers and sweeps.
 */
@Global()
@Module({
  providers: [
    {
      provide: JOB_QUEUE,
      inject: [AppConfigService],
      useFactory: (config: AppConfigService): JobQueue => {
        switch (config.get('JOB_QUEUE_DRIVER')) {
          case 'bullmq':
            return new BullMqJobQueue(config.get('REDIS_URL')!);
          case 'manual':
            return new LocalJobQueue(false);
          default:
            return new LocalJobQueue(true);
        }
      },
    },
    OutboxService,
    JobsCrossTenant,
    JobsService,
  ],
  exports: [JOB_QUEUE, OutboxService, JobsService],
})
export class JobsModule {}
