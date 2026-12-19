import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { PermissionMatrix } from './permission-matrix';

const catalog = [
  { key: 'branches.view', description: 'View branches', group: 'branches' },
  { key: 'branches.manage', description: 'Manage branches', group: 'branches' },
  { key: 'roles.view', description: 'View roles', group: 'roles' },
];
const all = new Set(catalog.map((p) => p.key));

describe('PermissionMatrix', () => {
  it('grants view together with manage', async () => {
    const onChange = vi.fn();
    render(
      <PermissionMatrix catalog={catalog} value={new Set()} onChange={onChange} grantable={all} />,
    );
    await userEvent.click(screen.getByLabelText(/Manage branches/));
    expect([...onChange.mock.calls[0]![0]].sort()).toEqual(['branches.manage', 'branches.view']);
  });

  it('removes manage together with view', async () => {
    const onChange = vi.fn();
    render(
      <PermissionMatrix
        catalog={catalog}
        value={new Set(['branches.view', 'branches.manage'])}
        onChange={onChange}
        grantable={all}
      />,
    );
    await userEvent.click(screen.getByLabelText(/View branches/));
    expect([...onChange.mock.calls[0]![0]]).toEqual([]);
  });

  it('disables permissions the editor does not hold', () => {
    render(
      <PermissionMatrix catalog={catalog} value={new Set()} grantable={new Set(['roles.view'])} />,
    );
    expect(screen.getByLabelText(/Manage branches/)).toBeDisabled();
    expect(screen.getByLabelText(/View roles/)).toBeEnabled();
  });
});
