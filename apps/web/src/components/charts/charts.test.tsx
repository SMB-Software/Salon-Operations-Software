import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { BarList } from './bar-list';
import { ColumnChart } from './column-chart';

describe('ColumnChart', () => {
  const points = [
    { label: '1 Dec', title: 'Tue 1 Dec', value: 1200, display: 'Rs 1,200.00' },
    { label: '2 Dec', title: 'Wed 2 Dec', value: 0, display: 'Rs 0.00' },
    { label: '3 Dec', title: 'Thu 3 Dec', value: 4800, display: 'Rs 4,800.00' },
  ];

  it('names every column with its value for screen readers', () => {
    render(<ColumnChart points={points} locale="en" label="Net sales" />);
    expect(screen.getByRole('figure', { name: 'Net sales' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Thu 3 Dec: Rs 4,800.00' })).toBeInTheDocument();
  });

  it('shows a tooltip on hover or focus, and clean axis ticks', () => {
    render(<ColumnChart points={points} locale="en" label="Net sales" />);
    fireEvent.focus(screen.getByRole('button', { name: 'Tue 1 Dec: Rs 1,200.00' }));
    expect(screen.getByRole('status')).toHaveTextContent('Rs 1,200.00');
    expect(screen.getByText('6,000')).toBeInTheDocument();
  });
});

describe('BarList', () => {
  it('lists labels and values, largest first as given', () => {
    render(
      <BarList
        items={[
          { key: 'a', label: 'Facial', value: 8000, display: 'Rs 8,000' },
          { key: 'b', label: 'Haircut', detail: '× 3', value: 4500, display: 'Rs 4,500' },
        ]}
      />,
    );
    const items = screen.getAllByRole('listitem');
    expect(items[0]).toHaveTextContent('FacialRs 8,000');
    expect(items[1]).toHaveTextContent('Haircut× 3Rs 4,500');
  });

  it('says so when there is nothing to show', () => {
    render(<BarList items={[]} empty="No expenses." />);
    expect(screen.getByText('No expenses.')).toBeInTheDocument();
  });
});
