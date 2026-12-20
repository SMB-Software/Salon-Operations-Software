import type { PayrollRun } from '@salon/shared';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useSessionStore } from '@/stores/session-store';
import { jsonResponse, renderWithProviders, sampleMe } from '@/test/render';
import { PayrollRunDetail } from './payroll-run-detail';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));

const RUN: PayrollRun = {
  id: 'run-1',
  name: 'December 2026',
  startDate: '2026-12-01',
  endDate: '2026-12-31',
  status: 'DRAFT',
  currencyCode: 'LKR',
  employeeCount: 1,
  totalGross: '56525.00',
  totalDeductions: '4000.00',
  totalNet: '52525.00',
  totalEmployer: '7500.00',
  calculatedAt: '2026-12-20T05:00:00.000Z',
  approvedAt: null,
  approvedBy: null,
  lockedAt: null,
  lockedBy: null,
  createdAt: '2026-12-20T05:00:00.000Z',
  payrolls: [
    {
      id: 'p-1',
      employeeId: 'e-1',
      employeeName: 'Nimal Stylist',
      jobTitle: 'Senior stylist',
      branchId: 'b1',
      basicSalary: '50000.00',
      commissionTotal: '1225.00',
      tipTotal: '300.00',
      grossPay: '56525.00',
      totalDeductions: '4000.00',
      employerContributions: '7500.00',
      netPay: '52525.00',
      items: [
        {
          id: 'i-1',
          type: 'EARNING',
          category: 'BASIC',
          name: 'Basic salary',
          amount: '50000.00',
          rate: null,
          baseAmount: null,
          advanceId: null,
          isManual: false,
          statutory: true,
        },
        {
          id: 'i-2',
          type: 'DEDUCTION',
          category: 'STATUTORY',
          name: 'EPF (employee)',
          amount: '4000.00',
          rate: '8.0000',
          baseAmount: '50000.00',
          advanceId: null,
          isManual: false,
          statutory: false,
        },
      ],
    },
  ],
};

describe('PayrollRunDetail', () => {
  const fetchMock = vi.fn<typeof fetch>();
  const as = (permissions: string[]) =>
    useSessionStore.setState({
      status: 'authenticated',
      accessToken: 'tok',
      me: { ...sampleMe, permissions },
      branchId: null,
    });

  beforeEach(() => {
    fetchMock.mockImplementation(async (input, init) => {
      const url = new URL(String(input));
      if (url.pathname.endsWith('/payroll/runs/run-1') && (init?.method ?? 'GET') === 'GET')
        return jsonResponse(200, { data: RUN });
      if (url.pathname.endsWith('/payroll/runs/run-1/approve')) {
        return jsonResponse(409, {
          error: {
            code: 'CONFLICT',
            message: 'Sales, salaries or advances changed since this payroll was calculated.',
            details: { _reason: ['PAYROLL_CHANGED'] },
          },
        });
      }
      return jsonResponse(404, { error: { code: 'NOT_FOUND', message: 'Not found' } });
    });
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    fetchMock.mockReset();
  });

  it('lets payroll staff review a draft but not approve it', async () => {
    as(['payroll.view', 'payroll.manage']);
    renderWithProviders(<PayrollRunDetail id="run-1" />);
    expect(await screen.findByText('Nimal Stylist')).toBeInTheDocument();
    expect(screen.getByText(/8% of .*50,000\.00/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Recalculate/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Add line/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Approve/ })).not.toBeInTheDocument();
    expect(screen.getByText(/ask the business owner to approve/)).toBeInTheDocument();
  });

  it('asks to recalculate when the payroll changed since review', async () => {
    const user = userEvent.setup();
    as(['payroll.view', 'payroll.manage', 'payroll.approve']);
    renderWithProviders(<PayrollRunDetail id="run-1" />);
    await user.click(await screen.findByRole('button', { name: /Approve/ }));
    await user.click(await screen.findByRole('button', { name: 'Approve' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/changed since/);
    expect(screen.getByRole('button', { name: 'Recalculate now' })).toBeInTheDocument();
  });
});
