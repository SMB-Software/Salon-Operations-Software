import 'reflect-metadata';
import { ConsoleLogger, Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { configureApp } from './bootstrap.js';
import { AppConfigService } from './config/app-config.service.js';
import { SWAGGER_PATH } from './common/http/swagger.js';

const LEVELS = ['fatal', 'error', 'warn', 'log', 'debug', 'verbose'] as const;

async function bootstrap(): Promise<void> {
  const json =
    (process.env.LOG_FORMAT ?? (process.env.NODE_ENV === 'production' ? 'json' : 'pretty')) ===
    'json';
  const level = (process.env.LOG_LEVEL ?? 'log') as (typeof LEVELS)[number];
  const logger = new ConsoleLogger({
    json,
    colors: !json,
    logLevels: LEVELS.slice(0, Math.max(LEVELS.indexOf(level), 0) + 1),
  });

  const app = await NestFactory.create(AppModule, { logger, bufferLogs: true });
  configureApp(app);

  const config = app.get(AppConfigService);
  const port = config.get('PORT');
  await app.listen(port);

  const log = new Logger('Bootstrap');
  log.log(`API listening on http://localhost:${port}/api/v1`);
  if (config.get('SWAGGER_ENABLED'))
    log.log(`Swagger UI at http://localhost:${port}/${SWAGGER_PATH}`);
}

await bootstrap();
