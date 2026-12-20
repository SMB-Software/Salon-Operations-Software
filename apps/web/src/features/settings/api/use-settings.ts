'use client';

import type {
  AuditLogEntry,
  Branch,
  BranchClosure,
  BranchSchedule,
  BusinessHours,
  Member,
  MembershipStatus,
  PermissionInfo,
  Role,
} from '@salon/shared';
import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { api } from '@/lib/api-client';
import { useReloadMe } from '@/lib/session';

// Query keys start with the module (docs/09 Data fetching).
export const settingsKeys = {
  branches: (params?: object) => ['branches', 'list', params ?? {}] as const,
  members: (params?: object) => ['members', 'list', params ?? {}] as const,
  roles: ['roles', 'list'] as const,
  permissions: ['roles', 'permissions'] as const,
  audit: (params?: object) => ['audit-logs', 'list', params ?? {}] as const,
};

// --- Branches -----------------------------------------------------------------

export interface BranchInput {
  name: string;
  code?: string;
  phone?: string | null;
  email?: string | null;
  addressLine1?: string | null;
  city?: string | null;
}

export function useBranches(params: { search?: string; status?: string; page?: number } = {}) {
  return useQuery({
    queryKey: settingsKeys.branches(params),
    queryFn: () =>
      api.list<Branch>('/branches', {
        query: { pageSize: 100, sort: 'name', order: 'asc', ...params },
      }),
    placeholderData: keepPreviousData,
  });
}

/**
 * Branch changes also change the header branch switcher (from /auth/me), so
 * successful mutations refresh the session's view as well.
 */
function useBranchMutation<TInput, TResult>(fn: (input: TInput) => Promise<TResult>) {
  const queryClient = useQueryClient();
  const refreshMe = useReloadMe();
  return useMutation({
    mutationFn: fn,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['branches'] });
      await refreshMe();
    },
  });
}

export const useCreateBranch = () =>
  useBranchMutation((input: BranchInput) => api.post<Branch>('/branches', input));
export const useUpdateBranch = () =>
  useBranchMutation(({ id, ...input }: BranchInput & { id: string }) =>
    api.patch<Branch>(`/branches/${id}`, input),
  );
export const useSetBranchStatus = () =>
  useBranchMutation(({ id, active }: { id: string; active: boolean }) =>
    api.post<Branch>(`/branches/${id}/${active ? 'activate' : 'deactivate'}`),
  );
export const useDeleteBranch = () =>
  useBranchMutation((id: string) => api.delete(`/branches/${id}`));

// --- Members & invitations -------------------------------------------------------

export interface AccessInput {
  roleIds: string[];
  allBranches: boolean;
  branchIds?: string[];
}

export function useMembers(
  params: { search?: string; status?: MembershipStatus; page?: number } = {},
) {
  return useQuery({
    queryKey: settingsKeys.members(params),
    queryFn: () =>
      api.list<Member>('/users', {
        query: { pageSize: 50, sort: 'name', order: 'asc', ...params },
      }),
    placeholderData: keepPreviousData,
  });
}

function useMemberMutation<TInput, TResult>(fn: (input: TInput) => Promise<TResult>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['members'] }),
  });
}

export const useInviteMember = () =>
  useMemberMutation((input: AccessInput & { email: string; fullName: string }) =>
    api.post<Member>('/users/invitations', input),
  );
export const useResendInvitation = () =>
  useMemberMutation((userId: string) => api.post<void>(`/users/invitations/${userId}/resend`));
export const useRevokeInvitation = () =>
  useMemberMutation((userId: string) => api.delete(`/users/invitations/${userId}`));
export const useUpdateMemberAccess = () =>
  useMemberMutation(({ userId, ...input }: AccessInput & { userId: string }) =>
    api.patch<Member>(`/users/${userId}`, input),
  );
export const useSetMemberStatus = () =>
  useMemberMutation(({ userId, active }: { userId: string; active: boolean }) =>
    api.post<Member>(`/users/${userId}/${active ? 'reactivate' : 'suspend'}`),
  );
export const useRemoveMember = () =>
  useMemberMutation((userId: string) => api.delete(`/users/${userId}`));

// --- Roles ----------------------------------------------------------------------

export interface RoleInput {
  name: string;
  description?: string | null;
  permissions: string[];
}

export function useRoles() {
  return useQuery({ queryKey: settingsKeys.roles, queryFn: () => api.get<Role[]>('/roles') });
}

export function usePermissionCatalog() {
  return useQuery({
    queryKey: settingsKeys.permissions,
    queryFn: () => api.get<PermissionInfo[]>('/permissions'),
    staleTime: Infinity,
  });
}

function useRoleMutation<TInput, TResult>(fn: (input: TInput) => Promise<TResult>) {
  const queryClient = useQueryClient();
  const refreshMe = useReloadMe();
  return useMutation({
    mutationFn: fn,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['roles'] });
      await queryClient.invalidateQueries({ queryKey: ['members'] });
      // Editing a role you hold changes your own permissions.
      await refreshMe();
    },
  });
}

export const useCreateRole = () =>
  useRoleMutation((input: RoleInput) => api.post<Role>('/roles', input));
export const useUpdateRole = () =>
  useRoleMutation(({ id, ...input }: Partial<RoleInput> & { id: string }) =>
    api.patch<Role>(`/roles/${id}`, input),
  );
export const useDeleteRole = () => useRoleMutation((id: string) => api.delete(`/roles/${id}`));

// --- Audit log ------------------------------------------------------------------

export interface AuditFilters {
  action?: string;
  entityType?: string;
}

export function useAuditLog(filters: AuditFilters) {
  return useInfiniteQuery({
    queryKey: settingsKeys.audit(filters),
    queryFn: ({ pageParam }) =>
      api.cursor<AuditLogEntry>('/audit-logs', {
        query: { limit: 50, cursor: pageParam, ...filters },
      }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.meta.nextCursor ?? undefined,
  });
}

// --- Branch opening hours & closures (Phase 2) ------------------------------------

export function useBranchSchedule(branchId: string | null) {
  return useQuery({
    queryKey: ['branches', 'schedule', branchId ?? ''],
    queryFn: () => api.get<BranchSchedule>(`/branches/${branchId}/schedule`),
    enabled: Boolean(branchId),
  });
}

function useScheduleMutation<TInput, TResult>(fn: (input: TInput) => Promise<TResult>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['branches', 'schedule'] });
      await queryClient.invalidateQueries({ queryKey: ['appointments', 'calendar'] });
    },
  });
}

export const useSetBusinessHours = () =>
  useScheduleMutation(({ branchId, hours }: { branchId: string; hours: BusinessHours[] }) =>
    api.put<BranchSchedule>(`/branches/${branchId}/hours`, { hours }),
  );
export const useAddClosure = () =>
  useScheduleMutation(
    ({ branchId, ...input }: { branchId: string; date: string; reason?: string | null }) =>
      api.post<BranchClosure>(`/branches/${branchId}/closures`, input),
  );
export const useRemoveClosure = () =>
  useScheduleMutation(({ branchId, closureId }: { branchId: string; closureId: string }) =>
    api.delete(`/branches/${branchId}/closures/${closureId}`),
  );
