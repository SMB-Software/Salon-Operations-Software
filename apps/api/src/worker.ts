import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { createAppLogger } from './config/logger.js';
import { JobsService } from './modules/jobs/jobs.service.js';

/**
 * The worker process (ADR-022): the same code as the API, without HTTP. It
 * relays the outbox, runs queued jobs (message sends, campaign dispatch) and
 * the schedules (reminders, expiry notices, alerts). Run one or more next to
 * the API: `node dist/worker.js` (JOB_QUEUE_DRIVER=bullmq, REDIS_URL set).
 */
async function bootstrap(): Promise<void> {
  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: createAppLogger(),
    bufferLogs: true,
  });
  app.enableShutdownHooks();
  await app.get(JobsService).startWorker();
  new Logger('Worker').log('Worker started');
}

await bootstrap();
