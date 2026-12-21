import type { PrismaService } from '../../database/prisma.service.js';
import type { BranchesService } from '../branches/branches.service.js';
import type { TenantsService } from '../tenants/tenants.service.js';
import type { AuditService } from '../audit/audit.service.js';
import { MAX_REPORT_DAYS, ReportsService } from './reports.service.js';

describe('ReportsService.dailySales (range rules)', () => {
  const withCurrentTenant = vi.fn();
  const service = new ReportsService(
    { withCurrentTenant } as unknown as PrismaService,
    {} as BranchesService,
    {} as TenantsService,
    {} as AuditService,
  );

  beforeEach(() => withCurrentTenant.mockReset().mockResolvedValue('report'));

  it('refuses a range that ends before it starts', () => {
    expect(() => service.dailySales({ from: '2026-12-10', to: '2026-12-09' })).toThrow(
      expect.objectContaining({ status: 422 }),
    );
    expect(withCurrentTenant).not.toHaveBeenCalled();
  });

  it(`allows at most ${MAX_REPORT_DAYS} days`, async () => {
    await expect(service.dailySales({ from: '2026-12-01', to: '2026-12-31' })).resolves.toBe(
      'report',
    );
    expect(() => service.dailySales({ from: '2026-12-01', to: '2027-01-01' })).toThrow(
      expect.objectContaining({ status: 422 }),
    );
  });
});

describe('ReportsService period reports (range rules)', () => {
  const withCurrentTenant = vi.fn().mockResolvedValue('report');
  const service = new ReportsService(
    { withCurrentTenant } as unknown as PrismaService,
    {} as BranchesService,
    {} as TenantsService,
    {} as AuditService,
  );

  it('allows a whole year (366 days) and no more', async () => {
    await expect(service.profitAndLoss({ from: '2028-01-01', to: '2028-12-31' })).resolves.toBe(
      'report',
    );
    expect(() => service.sales({ from: '2026-01-01', to: '2027-01-02' })).toThrow(
      expect.objectContaining({ status: 422 }),
    );
    expect(() => service.staffCosts({ from: '2026-02-01', to: '2026-01-01' })).toThrow(
      expect.objectContaining({ status: 422 }),
    );
  });
});
