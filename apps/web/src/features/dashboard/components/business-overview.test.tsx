import type { DashboardSummary } from '@salon/shared';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { BusinessOverview } from './business-overview';

const ctx = { locale: 'en-LK', currency: 'LKR', timeZone: 'Asia/Colombo' };
const takings = { invoiceCount: 2, netSales: '12800.00', collected: '12800.00' };
const zero = {
  netSales: '0.00',
  refunds: '0.00',
  serviceCharge: '0.00',
  productCost: '0.00',
  consumablesCost: '0.00',
  commissions: '0.00',
  salaries: '0.00',
  employerContributions: '0.00',
  expenses: '0.00',
  stockLosses: '0.00',
  revenue: '0.00',
  costOfSales: '0.00',
  grossProfit: '0.00',
  operatingExpenses: '0.00',
  netProfit: '0.00',
};
const base: DashboardSummary = {
  branchId: null,
  today: '2026-12-21',
  currencyCode: 'LKR',
  sales: null,
  finance: null,
  stock: null,
};

describe('BusinessOverview', () => {
  it('renders nothing when the role sees none of the sections', () => {
    const { container } = render(<BusinessOverview summary={base} ctx={ctx} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('compares this month with the same days last month', () => {
    render(
      <BusinessOverview
        ctx={ctx}
        summary={{
          ...base,
          sales: {
            today: takings,
            monthToDate: takings,
            previousMonthToDate: { ...takings, netSales: '10000.00' },
            trend: [{ date: '2026-12-21', netSales: '12800.00', collected: '12800.00' }],
            topItems: [],
            topStaff: [],
            paymentMix: [],
          },
        }}
      />,
    );
    expect(screen.getByText('Sales this month')).toBeInTheDocument();
    expect(screen.getByText(/\+28(\.0)?% on the same days last month/)).toBeInTheDocument();
    expect(screen.queryByText('Profit this month')).not.toBeInTheDocument();
  });

  it('shows a loss, draft payroll and low stock', () => {
    render(
      <BusinessOverview
        ctx={ctx}
        summary={{
          ...base,
          finance: {
            month: '2026-12',
            monthToDate: { ...zero, netProfit: '-5000.00' },
            draftPayrollRuns: 1,
          },
          stock: { lowStockCount: 2, stockValue: '12000.00', uncostedProducts: 0 },
        }}
      />,
    );
    expect(screen.getByLabelText('Loss')).toBeInTheDocument();
    expect(screen.getByText(/1 payroll run in draft/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '2 products running low' })).toBeInTheDocument();
  });
});
