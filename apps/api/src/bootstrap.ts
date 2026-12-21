import { type INestApplication, VersioningType } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { API_DEFAULT_VERSION, API_PREFIX, REQUEST_ID_HEADER } from '@salon/shared';
import helmet from 'helmet';
import { setupSwagger } from './common/http/swagger.js';
import { createValidationPipe } from './common/validation/validation.js';
import { AppConfigService } from './config/app-config.service.js';

/**
 * Applies the HTTP pipeline shared by main.ts and the e2e tests, so tests
 * exercise exactly what production runs.
 */
export function configureApp(app: INestApplication): void {
  const config = app.get(AppConfigService);
  const express = app as NestExpressApplication;

  if (config.get('TRUST_PROXY')) express.set('trust proxy', 1);
  express.disable('x-powered-by');

  app.use(helmet());
  app.enableCors({
    origin: config.get('CORS_ORIGINS'),
    credentials: true,
    // Downloads (exports, receipts) name their file in Content-Disposition.
    exposedHeaders: [REQUEST_ID_HEADER, 'Content-Disposition'],
  });

  // URI versioning: /api/v1/...
  app.setGlobalPrefix(API_PREFIX);
  app.enableVersioning({ type: VersioningType.URI, defaultVersion: API_DEFAULT_VERSION });

  app.useGlobalPipes(createValidationPipe());
  app.enableShutdownHooks();

  if (config.get('SWAGGER_ENABLED')) setupSwagger(app);
}
