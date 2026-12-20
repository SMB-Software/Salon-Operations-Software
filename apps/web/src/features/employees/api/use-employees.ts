'use client';

import type {
  AttendanceRecord,
  Employee,
  EmployeeStatus,
  Leave,
  LeaveType,
  RosterEntry,
  ShiftRule,
} from '@salon/shared';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api-client';

export const employeeKeys = {
  all: ['employees'] as const,
  list: (params: object) => ['employees', 'list', params] as const,
  schedule: (id: string) => ['employees', 'schedule', id] as const,
  leaves: (id: string) => ['employees', 'leaves', id] as const,
  roster: (params: object) => ['employees', 'roster', params] as const,
  attendance: (params: object) => ['employees', 'attendance', params] as const,
};

export interface EmployeeInput {
  fullName: string;
  branchId: string;
  userId?: string | null;
  jobTitle?: string | null;
  phone?: string | null;
  email?: string | null;
  bookable?: boolean;
  serviceIds?: string[];
  status?: EmployeeStatus;
}

export interface ShiftInput {
  branchId: string;
  startMinute: number;
  endMinute: number;
}

export function useEmployees(
  params: { branchId?: string; status?: EmployeeStatus; search?: string } = {},
) {
  return useQuery({
    queryKey: employeeKeys.list(params),
    queryFn: () =>
      api.list<Employee>('/employees', {
        query: { pageSize: 100, sort: 'sortOrder', order: 'asc', ...params },
      }),
    placeholderData: keepPreviousData,
  });
}

export function useShiftRules(employeeId: string) {
  return useQuery({
    queryKey: employeeKeys.schedule(employeeId),
    queryFn: () => api.get<ShiftRule[]>(`/employees/${employeeId}/schedule`),
  });
}

export function useLeaves(employeeId: string) {
  return useQuery({
    queryKey: employeeKeys.leaves(employeeId),
    queryFn: () => api.get<Leave[]>(`/employees/${employeeId}/leaves`),
  });
}

export function useRoster(params: { branchId: string | null; from: string; to: string }) {
  return useQuery({
    queryKey: employeeKeys.roster(params),
    queryFn: () => api.get<RosterEntry[]>('/rosters', { query: params }),
    enabled: Boolean(params.branchId),
    placeholderData: keepPreviousData,
  });
}

export function attendanceQuery(params: { branchId: string | null; date: string }) {
  return {
    queryKey: employeeKeys.attendance(params),
    queryFn: () => api.get<AttendanceRecord[]>('/attendance', { query: params }),
    enabled: Boolean(params.branchId),
  };
}

export function useAttendance(params: { branchId: string | null; date: string }) {
  return useQuery(attendanceQuery(params));
}

function useStaffMutation<TInput, TResult>(fn: (input: TInput) => Promise<TResult>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: employeeKeys.all });
      // Rosters and leave change what the calendar shows.
      await queryClient.invalidateQueries({ queryKey: ['appointments', 'calendar'] });
    },
  });
}

export const useCreateEmployee = () =>
  useStaffMutation((input: EmployeeInput) => api.post<Employee>('/employees', input));
export const useUpdateEmployee = () =>
  useStaffMutation(({ id, ...input }: Partial<EmployeeInput> & { id: string }) =>
    api.patch<Employee>(`/employees/${id}`, input),
  );
export const useDeleteEmployee = () =>
  useStaffMutation((id: string) => api.delete(`/employees/${id}`));

export const useSetWeeklySchedule = () =>
  useStaffMutation(
    ({
      employeeId,
      shifts,
    }: {
      employeeId: string;
      shifts: (ShiftInput & { weekday: number })[];
    }) => api.put<ShiftRule[]>(`/employees/${employeeId}/schedule`, { shifts }),
  );
export const useSetDatedSchedule = () =>
  useStaffMutation(
    ({ employeeId, date, shifts }: { employeeId: string; date: string; shifts: ShiftInput[] }) =>
      api.put<ShiftRule[]>(`/employees/${employeeId}/schedule/${date}`, { shifts }),
  );
export const useClearDatedSchedule = () =>
  useStaffMutation(({ employeeId, date }: { employeeId: string; date: string }) =>
    api.delete(`/employees/${employeeId}/schedule/${date}`),
  );

export const useAddLeave = () =>
  useStaffMutation(
    ({
      employeeId,
      ...input
    }: {
      employeeId: string;
      type: LeaveType;
      startsAt: string;
      endsAt: string;
      reason?: string | null;
    }) => api.post<Leave>(`/employees/${employeeId}/leaves`, input),
  );
export const useCancelLeave = () =>
  useStaffMutation(({ employeeId, leaveId }: { employeeId: string; leaveId: string }) =>
    api.post<Leave>(`/employees/${employeeId}/leaves/${leaveId}/cancel`),
  );

export const useClockIn = () =>
  useStaffMutation((input: { employeeId: string; branchId: string }) =>
    api.post<AttendanceRecord>('/attendance/clock-in', input),
  );
export const useClockOut = () =>
  useStaffMutation((input: { employeeId: string }) =>
    api.post<AttendanceRecord>('/attendance/clock-out', input),
  );
