import { render, screen } from '@testing-library/react';
import { Users } from 'lucide-react';
import { describe, expect, it } from 'vitest';
import { StatCard } from './stat-card';

describe('StatCard', () => {
  it('renders a value', () => {
    render(<StatCard label="Clients" value="1,204" icon={Users} />);
    expect(screen.getByText('1,204')).toBeInTheDocument();
  });

  it('renders an em dash, never a fake number, when there is no data', () => {
    render(<StatCard label="Clients" value={null} icon={Users} hint="Available in Phase 2" />);
    expect(screen.getByText('—')).toBeInTheDocument();
    expect(screen.getByText('Available in Phase 2')).toBeInTheDocument();
  });
});
