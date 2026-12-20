import { type ArgumentsHost, ConflictException, Logger, NotFoundException } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client.js';
import { RequestContext } from '../context/request-context.js';
import { businessRule } from '../errors/reasoned.exception.js';
import { ValidationFailedException } from '../validation/validation.js';
import { AllExceptionsFilter } from './all-exceptions.filter.js';

function run(exception: unknown) {
  const response = {
    statusCode: 0,
    body: undefined as unknown,
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    json(body: unknown) {
      this.body = body;
      return this;
    },
    getHeader: () => undefined,
  };
  const host = {
    switchToHttp: () => ({
      getRequest: () => ({ originalUrl: '/api/v1/things?x=1' }),
      getResponse: () => response,
    }),
  } as unknown as ArgumentsHost;
  RequestContext.run({ requestId: 'req-12345678' }, () =>
    new AllExceptionsFilter().catch(exception, host),
  );
  return response as { statusCode: number; body: { error: Record<string, unknown> } };
}

describe('AllExceptionsFilter', () => {
  beforeAll(() => {
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  });

  it('renders HTTP exceptions in the error envelope', () => {
    const { statusCode, body } = run(new NotFoundException('Branch not found'));
    expect(statusCode).toBe(404);
    expect(body.error).toMatchObject({
      code: 'NOT_FOUND',
      message: 'Branch not found',
      requestId: 'req-12345678',
      path: '/api/v1/things',
    });
  });

  it('includes validation details', () => {
    const { statusCode, body } = run(new ValidationFailedException({ email: ['bad'] }));
    expect(statusCode).toBe(400);
    expect(body.error).toMatchObject({ code: 'VALIDATION_FAILED', details: { email: ['bad'] } });
  });

  it('maps Prisma unique violations to 409', () => {
    const error = new Prisma.PrismaClientKnownRequestError('unique', {
      code: 'P2002',
      clientVersion: 'test',
    });
    expect(run(error).statusCode).toBe(409);
  });

  it('maps exclusion-constraint violations (overlapping bookings) to 409', () => {
    const error = new Prisma.PrismaClientKnownRequestError('Database error. Code: `23P01`.', {
      code: 'P2039',
      clientVersion: 'test',
      meta: { driverAdapterError: { cause: { originalCode: '23P01', originalMessage: 'x' } } },
    });
    const { statusCode, body } = run(error);
    expect(statusCode).toBe(409);
    expect(body.error.code).toBe('CONFLICT');
  });

  it('hides internals of unexpected errors', () => {
    const { statusCode, body } = run(new Error('relation "secret_table" does not exist'));
    expect(statusCode).toBe(500);
    expect(body.error.message).toBe('Internal server error');
    expect(JSON.stringify(body)).not.toContain('secret_table');
  });

  it('keeps conflict messages', () => {
    expect(run(new ConflictException('Slug taken')).body.error.message).toBe('Slug taken');
  });

  it('exposes business-rule reasons for the UI', () => {
    const { statusCode, body } = run(businessRule('LAST_OWNER', 'Keep at least one owner'));
    expect(statusCode).toBe(422);
    expect(body.error).toMatchObject({
      code: 'UNPROCESSABLE',
      message: 'Keep at least one owner',
      details: { _reason: ['LAST_OWNER'] },
    });
  });
});
