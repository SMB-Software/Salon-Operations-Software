'use client';

import type { PermissionInfo } from '@salon/shared';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';

/** Human labels for permission groups ("branches" → "Branches"). */
const GROUP_LABELS: Record<string, string> = {
  dashboard: 'Dashboard',
  branches: 'Branches',
  users: 'Team',
  roles: 'Roles',
  settings: 'Settings',
  'audit-logs': 'Audit log',
};

export function groupPermissions(catalog: PermissionInfo[]): [string, PermissionInfo[]][] {
  const groups = new Map<string, PermissionInfo[]>();
  for (const permission of catalog) {
    groups.set(permission.group, [...(groups.get(permission.group) ?? []), permission]);
  }
  return [...groups.entries()];
}

interface PermissionMatrixProps {
  catalog: PermissionInfo[];
  value: ReadonlySet<string>;
  onChange?: (next: Set<string>) => void;
  /** Permissions the editor may grant (you can only grant what you hold). */
  grantable: ReadonlySet<string>;
  readOnly?: boolean;
}

/**
 * The permissions of a role, grouped by area. Granting "manage" also grants
 * "view" in the same area, and removing "view" removes "manage", since one
 * is useless without the other.
 */
export function PermissionMatrix({
  catalog,
  value,
  onChange,
  grantable,
  readOnly = false,
}: PermissionMatrixProps) {
  const set = (key: string, on: boolean) => {
    const next = new Set(value);
    const group = key.slice(0, key.lastIndexOf('.'));
    const view = `${group}.view`;
    if (on) {
      next.add(key);
      if (key !== view && catalog.some((p) => p.key === view) && grantable.has(view))
        next.add(view);
    } else {
      next.delete(key);
      if (key === view) for (const p of catalog) if (p.group === group) next.delete(p.key);
    }
    onChange?.(next);
  };

  return (
    <div className="divide-y rounded-md border">
      {groupPermissions(catalog).map(([group, permissions]) => (
        <fieldset key={group} className="grid gap-2 p-3 sm:grid-cols-[9rem_1fr]">
          <legend className="sr-only">{GROUP_LABELS[group] ?? group}</legend>
          <p aria-hidden className="text-sm font-medium">
            {GROUP_LABELS[group] ?? group}
          </p>
          <div className="space-y-2">
            {permissions.map((permission) => {
              const id = `perm-${permission.key}`;
              const disabled =
                readOnly || (!grantable.has(permission.key) && !value.has(permission.key));
              return (
                <div key={permission.key} className="flex items-start gap-2">
                  <Checkbox
                    id={id}
                    checked={value.has(permission.key)}
                    disabled={disabled}
                    onCheckedChange={(on) => set(permission.key, on === true)}
                  />
                  <Label htmlFor={id} className="leading-tight font-normal">
                    {permission.description}
                    <span className="block font-mono text-[11px] text-muted-foreground">
                      {permission.key}
                    </span>
                  </Label>
                </div>
              );
            })}
          </div>
        </fieldset>
      ))}
    </div>
  );
}
