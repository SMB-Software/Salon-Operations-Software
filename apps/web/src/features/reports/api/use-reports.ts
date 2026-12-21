'use client';

import type {
  ClientBenefitsReport,
  DashboardSummary,
  ExpenseReport,
  ExportFormat,
  ProfitAndLossReport,
  SalesReport,
  StaffCostReport,
  StockValuationReport,
} from '@salon/shared';
import { keepPreviousData, useMutation, useQuery } from '@tanstack/react-query';
import { api, saveFile } from '@/lib/api-client';

/** Reports API (Phase 7). Every report has an `/export` twin for CSV or Excel. */
export interface PeriodParams {
  branchId?: string;
  from: string;
  to: string;
}

export const REPORTS = {
  sales: '/reports/sales',
  'daily-sales': '/reports/daily-sales',
  'profit-and-loss': '/reports/profit-and-loss',
  'staff-costs': '/reports/staff-costs',
  'stock-valuation': '/reports/stock-valuation',
  expenses: '/reports/expenses',
  'client-benefits': '/reports/client-benefits',
} as const;
export type ReportName = keyof typeof REPORTS;

function usePeriodReport<T>(name: ReportName, params: PeriodParams, enabled: boolean) {
  return useQuery({
    queryKey: ['reports', name, params],
    queryFn: () => api.get<T>(REPORTS[name], { query: { ...params } }),
    enabled: enabled && Boolean(params.from && params.to),
    placeholderData: keepPreviousData,
  });
}

export const useSalesReport = (p: PeriodParams, enabled = true) =>
  usePeriodReport<SalesReport>('sales', p, enabled);
export const useProfitAndLoss = (p: PeriodParams, enabled = true) =>
  usePeriodReport<ProfitAndLossReport>('profit-and-loss', p, enabled);
export const useStaffCosts = (p: PeriodParams, enabled = true) =>
  usePeriodReport<StaffCostReport>('staff-costs', p, enabled);
export const useExpenseReport = (p: PeriodParams, enabled = true) =>
  usePeriodReport<ExpenseReport>('expenses', p, enabled);
export const useClientBenefits = (p: PeriodParams, enabled = true) =>
  usePeriodReport<ClientBenefitsReport>('client-benefits', p, enabled);

export function useStockValuation(params: { branchId?: string; asOf?: string }) {
  return useQuery({
    queryKey: ['reports', 'stock-valuation', params],
    queryFn: () =>
      api.get<StockValuationReport>(REPORTS['stock-valuation'], { query: { ...params } }),
    placeholderData: keepPreviousData,
  });
}

/** Downloads a report as CSV or Excel (permission-checked and audited by the API). */
export function useExportReport() {
  return useMutation({
    mutationFn: async ({
      name,
      params,
      format,
    }: {
      name: ReportName;
      params: object;
      format: ExportFormat;
    }) => saveFile(await api.download(`${REPORTS[name]}/export`, { query: { ...params, format } })),
  });
}

/** GET /dashboard: each section is null when the role can't see it. */
export function useDashboardSummary(branchId: string | null, enabled = true) {
  return useQuery({
    queryKey: ['dashboard', 'summary', branchId],
    queryFn: () =>
      api.get<DashboardSummary>('/dashboard', { query: { branchId: branchId ?? undefined } }),
    enabled,
    refetchInterval: 5 * 60_000,
  });
}

/** The owner's full data export (ZIP). */
export function useDataExport() {
  return useMutation({
    mutationFn: async () => saveFile(await api.download('/data-export')),
  });
}
