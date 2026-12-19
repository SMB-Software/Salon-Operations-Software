import type { Prisma } from '../../generated/prisma/client.js';
import type { MemberResponseDto } from './dto/member.dto.js';

export const memberSelect = {
  userId: true,
  status: true,
  allBranches: true,
  invitedAt: true,
  joinedAt: true,
  createdAt: true,
  user: { select: { email: true, fullName: true, lastLoginAt: true } },
  roles: {
    select: { role: { select: { id: true, key: true, name: true } } },
    orderBy: { role: { name: 'asc' } },
  },
  branches: {
    where: { branch: { deletedAt: null } },
    select: { branch: { select: { id: true, name: true, code: true } } },
    orderBy: { branch: { name: 'asc' } },
  },
} as const satisfies Prisma.TenantMembershipSelect;

export type MemberRow = Prisma.TenantMembershipGetPayload<{ select: typeof memberSelect }>;

export function toMemberDto(row: MemberRow): MemberResponseDto {
  return {
    userId: row.userId,
    email: row.user.email,
    fullName: row.user.fullName,
    status: row.status,
    roles: row.roles.map((r) => r.role),
    allBranches: row.allBranches,
    branches: row.allBranches ? [] : row.branches.map((b) => b.branch),
    invitedAt: row.invitedAt?.toISOString() ?? null,
    joinedAt: row.joinedAt?.toISOString() ?? null,
    lastLoginAt: row.user.lastLoginAt?.toISOString() ?? null,
  };
}

/** Audit view of a member's access (names and codes, not ids, so the log reads well). */
export function accessSnapshot(row: MemberRow) {
  return {
    status: row.status,
    roles: row.roles.map((r) => r.role.name),
    allBranches: row.allBranches,
    branches: row.allBranches ? [] : row.branches.map((b) => b.branch.code),
  };
}
