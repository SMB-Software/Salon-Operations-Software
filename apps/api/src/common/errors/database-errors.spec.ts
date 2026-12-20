import { Prisma } from '../../generated/prisma/client.js';
import {
  databaseViolation,
  isExclusionViolation,
  isForeignKeyViolation,
  isUniqueViolation,
} from './database-errors.js';

/** The shape Prisma 7 + @prisma/adapter-pg produce for constraint errors. */
const driverError = (prismaCode: string, sqlState: string, message: string) =>
  new Prisma.PrismaClientKnownRequestError(`Database error. Code: \`${sqlState}\`.`, {
    code: prismaCode,
    clientVersion: 'test',
    meta: {
      driverAdapterError: {
        name: 'DriverAdapterError',
        cause: { originalCode: sqlState, originalMessage: message, kind: 'postgres' },
      },
    },
  });

describe('database errors', () => {
  it('recognises the double-booking exclusion constraints', () => {
    const error = driverError(
      'P2039',
      '23P01',
      'conflicting key value violates exclusion constraint "appointment_services_no_employee_overlap"',
    );
    expect(databaseViolation(error)).toEqual({
      sqlState: '23P01',
      constraint: 'appointment_services_no_employee_overlap',
    });
    expect(isExclusionViolation(error)).toBe(true);
    expect(isExclusionViolation(error, 'appointment_services_no_employee_overlap')).toBe(true);
    expect(isExclusionViolation(error, 'appointment_services_no_resource_overlap')).toBe(false);
  });

  it('recognises unique and foreign-key violations', () => {
    expect(isUniqueViolation(driverError('P2002', '23505', 'unique'))).toBe(true);
    expect(isForeignKeyViolation(driverError('P2003', '23503', 'fk'))).toBe(true);
    const bare = new Prisma.PrismaClientKnownRequestError('dup', {
      code: 'P2002',
      clientVersion: 'test',
    });
    expect(isUniqueViolation(bare)).toBe(true);
  });

  it('ignores anything that is not a database constraint error', () => {
    expect(databaseViolation(new Error('boom'))).toBeNull();
    expect(isExclusionViolation(undefined)).toBe(false);
  });
});
