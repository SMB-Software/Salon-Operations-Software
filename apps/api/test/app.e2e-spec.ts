import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/bootstrap.js';

const hasDatabase = Boolean(process.env.TEST_DATABASE_URL);

describe('HTTP foundation (e2e)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication({ logger: ['error'], rawBody: true });
    configureApp(app);
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('GET /api/v1/health → 200 in the data envelope', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/health').expect(200);
    expect(res.body).toEqual({ data: expect.objectContaining({ status: 'ok' }) });
  });

  it('echoes a safe request id and generates one otherwise', async () => {
    const echoed = await request(app.getHttpServer())
      .get('/api/v1/health')
      .set('x-request-id', 'client-req-0001');
    expect(echoed.headers['x-request-id']).toBe('client-req-0001');

    const generated = await request(app.getHttpServer())
      .get('/api/v1/health')
      .set('x-request-id', 'bad id <script>');
    expect(generated.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('GET /api/v1/health/ready reflects database reachability', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/health/ready');
    if (hasDatabase) {
      expect(res.status).toBe(200);
    } else {
      expect(res.status).toBe(503);
      expect(res.body.error.code).toBe('SERVICE_UNAVAILABLE');
      expect(res.body.error.details).toEqual({ database: ['down'] });
      expect(JSON.stringify(res.body)).not.toContain('127.0.0.1');
    }
  });

  it('unknown routes return the error envelope', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/does-not-exist').expect(404);
    expect(res.body.error).toMatchObject({ code: 'NOT_FOUND', path: '/api/v1/does-not-exist' });
    expect(res.body.error.requestId).toBe(res.headers['x-request-id']);
  });

  it('unversioned paths are not served', async () => {
    await request(app.getHttpServer()).get('/api/health').expect(404);
  });

  it('serves the OpenAPI document', async () => {
    const res = await request(app.getHttpServer()).get('/api/docs-json').expect(200);
    expect(res.body.openapi).toMatch(/^3\./);
    expect(Object.keys(res.body.paths)).toEqual(
      expect.arrayContaining([
        '/api/v1/health',
        '/api/v1/health/ready',
        '/api/v1/auth/sign-in',
        '/api/v1/tenants',
        '/api/v1/branches',
        '/api/v1/users/invitations',
        '/api/v1/audit-logs',
        '/api/v1/platform/tenants',
      ]),
    );
  });

  it('sets security headers and no x-powered-by', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/health');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-powered-by']).toBeUndefined();
  });
});
