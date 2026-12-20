'use client';

import type {
  AdvanceStatus,
  ContributionKind,
  ContributionRule,
  EmployeeAdvance,
  Payroll,
  PayrollEmployee,
  PayrollRun,
  PayrollRunSummary,
  PayrollStatus,
  Payslip,
  SalaryItemType,
  SalaryStructure,
} from '@salon/shared';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api-client';

/**
 * Payroll API (Phase 4): set-up (salary structures, statutory contributions,
 * advances) and monthly runs (draft → approved → locked), plus payslips.
 */
export const payrollKeys = {
  all: ['payroll'] as const,
  employees: ['payroll', 'employees'] as const,
  structures: (employeeId: string) => ['payroll', 'structures', employeeId] as const,
  contributions: ['payroll', 'contribution-rules'] as const,
  advances: (params: object) => ['payroll', 'advances', params] as const,
  runs: (params: object) => ['payroll', 'runs', params] as const,
  run: (id: string) => ['payroll', 'run', id] as const,
  payslip: (id: string) => ['payroll', 'payslip', id] as const,
  myPayslips: ['payroll', 'payslips', 'mine'] as const,
};

/** GET /payroll/payslips/mine: own payrolls of locked runs. */
export type OwnPayslip = Payroll & { runId: string; runName: string; endDate: string };

export interface SalaryStructureInput {
  employeeId: string;
  effectiveFrom: string;
  basicSalary: string;
  statutoryApplies?: boolean;
  notes?: string | null;
  items?: { type: SalaryItemType; name: string; amount: string; statutory?: boolean }[];
}

export interface ContributionRuleInput {
  name: string;
  kind: ContributionKind;
  rate: string;
  includesCommission?: boolean;
  isActive?: boolean;
  sortOrder?: number;
}

export interface AdvanceInput {
  employeeId: string;
  amount: string;
  issuedOn: string;
  reason: string;
  installmentAmount?: string | null;
}

// --- Queries ------------------------------------------------------------------

export function usePayrollEmployees() {
  return useQuery({
    queryKey: payrollKeys.employees,
    queryFn: () => api.get<PayrollEmployee[]>('/payroll/employees'),
  });
}

export function useSalaryStructures(employeeId: string | null) {
  return useQuery({
    queryKey: payrollKeys.structures(employeeId ?? ''),
    queryFn: () =>
      api.get<SalaryStructure[]>('/payroll/salary-structures', { query: { employeeId } }),
    enabled: Boolean(employeeId),
  });
}

export function useContributionRules() {
  return useQuery({
    queryKey: payrollKeys.contributions,
    queryFn: () => api.get<ContributionRule[]>('/payroll/contribution-rules'),
  });
}

export function useAdvances(params: { employeeId?: string; status?: AdvanceStatus } = {}) {
  return useQuery({
    queryKey: payrollKeys.advances(params),
    queryFn: () => api.get<EmployeeAdvance[]>('/payroll/advances', { query: { ...params } }),
  });
}

export function usePayrollRuns(params: { page?: number; status?: PayrollStatus } = {}) {
  return useQuery({
    queryKey: payrollKeys.runs(params),
    queryFn: () =>
      api.list<PayrollRunSummary>('/payroll/runs', { query: { pageSize: 12, ...params } }),
    placeholderData: keepPreviousData,
  });
}

export function usePayrollRun(id: string) {
  return useQuery({
    queryKey: payrollKeys.run(id),
    queryFn: () => api.get<PayrollRun>(`/payroll/runs/${id}`),
  });
}

export function usePayslip(payrollId: string) {
  return useQuery({
    queryKey: payrollKeys.payslip(payrollId),
    queryFn: () => api.get<Payslip>(`/payroll/payslips/${payrollId}`),
  });
}

export function useMyPayslips(options: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: payrollKeys.myPayslips,
    queryFn: () => api.get<OwnPayslip[]>('/payroll/payslips/mine'),
    enabled: options.enabled ?? true,
  });
}

// --- Mutations ----------------------------------------------------------------

/** Payroll changes may touch runs, set-up and (on lock) the commission ledger. */
function usePayrollMutation<TInput, TResult>(fn: (input: TInput) => Promise<TResult>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: payrollKeys.all }),
        queryClient.invalidateQueries({ queryKey: ['commissions'] }),
      ]);
    },
  });
}

export const useCreateSalaryStructure = () =>
  usePayrollMutation((input: SalaryStructureInput) =>
    api.post<SalaryStructure>('/payroll/salary-structures', input),
  );
export const useUpdateSalaryStructure = () =>
  usePayrollMutation(
    ({ id, ...input }: Partial<Omit<SalaryStructureInput, 'employeeId'>> & { id: string }) =>
      api.put<SalaryStructure>(`/payroll/salary-structures/${id}`, input),
  );
export const useDeleteSalaryStructure = () =>
  usePayrollMutation((id: string) => api.delete(`/payroll/salary-structures/${id}`));

export const useCreateContributionRule = () =>
  usePayrollMutation((input: ContributionRuleInput) =>
    api.post<ContributionRule>('/payroll/contribution-rules', input),
  );
export const useUpdateContributionRule = () =>
  usePayrollMutation(({ id, ...input }: Partial<ContributionRuleInput> & { id: string }) =>
    api.patch<ContributionRule>(`/payroll/contribution-rules/${id}`, input),
  );

export const useCreateAdvance = () =>
  usePayrollMutation((input: AdvanceInput) =>
    api.post<EmployeeAdvance>('/payroll/advances', input),
  );
export const useCancelAdvance = () =>
  usePayrollMutation((id: string) => api.post<EmployeeAdvance>(`/payroll/advances/${id}/cancel`));

export const useCreatePayrollRun = () =>
  usePayrollMutation((input: { month: string }) => api.post<PayrollRun>('/payroll/runs', input));

/** recalculate | approve | reopen | lock */
export type RunAction = 'recalculate' | 'approve' | 'reopen' | 'lock';
export const usePayrollRunAction = () =>
  usePayrollMutation(({ id, action }: { id: string; action: RunAction }) =>
    api.post<PayrollRun>(`/payroll/runs/${id}/${action}`),
  );

export const useDeletePayrollRun = () =>
  usePayrollMutation((id: string) => api.delete(`/payroll/runs/${id}`));

export const useAddPayrollItem = () =>
  usePayrollMutation(
    ({
      runId,
      payrollId,
      ...input
    }: {
      runId: string;
      payrollId: string;
      type: 'EARNING' | 'DEDUCTION';
      name: string;
      amount: string;
      statutory?: boolean;
    }) => api.post<PayrollRun>(`/payroll/runs/${runId}/payrolls/${payrollId}/items`, input),
  );

export const useRemovePayrollItem = () =>
  usePayrollMutation(
    ({ runId, payrollId, itemId }: { runId: string; payrollId: string; itemId: string }) =>
      api.delete(`/payroll/runs/${runId}/payrolls/${payrollId}/items/${itemId}`),
  );
