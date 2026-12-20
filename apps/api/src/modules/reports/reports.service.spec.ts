import type { PrismaService } from '../../database/prisma.service.js';
import type { BranchesService } from '../branches/branches.service.js';
import type { TenantsService } from '../tenants/tenants.service.js';
import { MAX_REPORT_DAYS, ReportsService } from './reports.service.js';

describe('ReportsService.dailySales (range rules)', () => {
  const withCurrentTenant = vi.fn();
  const service = new ReportsService(
    { withCurrentTenant } as unknown as PrismaService,
    {} as BranchesService,
    {} as TenantsService,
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
