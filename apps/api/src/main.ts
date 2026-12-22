import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { configureApp } from './bootstrap.js';
import { AppConfigService } from './config/app-config.service.js';
import { createAppLogger } from './config/logger.js';
import { SWAGGER_PATH } from './common/http/swagger.js';
import { JobsService } from './modules/jobs/jobs.service.js';

async function bootstrap(): Promise<void> {
  // rawBody: webhook signatures (WhatsApp) are computed over the exact bytes.
  const app = await NestFactory.create(AppModule, {
    logger: createAppLogger(),
    bufferLogs: true,
    rawBody: true,
  });
  configureApp(app);

  const config = app.get(AppConfigService);
  const port = config.get('PORT');
  await app.listen(port);

  const log = new Logger('Bootstrap');
  log.log(`API listening on http://localhost:${port}/api/v1`);
  if (config.get('SWAGGER_ENABLED'))
    log.log(`Swagger UI at http://localhost:${port}/${SWAGGER_PATH}`);

  // Development: run the jobs in the API process (production runs `worker`).
  if (config.get('JOBS_IN_API')) {
    await app.get(JobsService).startWorker();
  }
}

await bootstrap();
