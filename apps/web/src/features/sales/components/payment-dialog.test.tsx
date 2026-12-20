import type { PaymentMethod } from '@salon/shared';
import { fireEvent, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { renderWithProviders } from '@/test/render';
import { PaymentDialog } from './payment-dialog';

const methods: PaymentMethod[] = [
  { id: 'cash', name: 'Cash', type: 'CASH', isActive: true, sortOrder: 0 },
  { id: 'card', name: 'Card', type: 'CARD', isActive: true, sortOrder: 1 },
];

function renderDialog(onSubmit = vi.fn()) {
  renderWithProviders(
    <PaymentDialog
      title="Sale"
      due="3245.00"
      methods={methods}
      pending={false}
      error={null}
      onSubmit={onSubmit}
      onClose={() => undefined}
    />,
  );
  return onSubmit;
}

describe('PaymentDialog', () => {
  it('shows the change for cash and sends the tendered amount', () => {
    const onSubmit = renderDialog();
    fireEvent.change(screen.getByLabelText('Cash handed over (optional)'), {
      target: { value: '5000' },
    });
    expect(screen.getByText(/Change:/)).toHaveTextContent('1,755.00');
    fireEvent.click(screen.getByRole('button', { name: /Take/ }));
    expect(onSubmit).toHaveBeenCalledWith([
      { methodId: 'cash', amount: '3245.00', tenderedAmount: '5000' },
    ]);
  });

  it('splits a payment and refuses more than is due', () => {
    const onSubmit = renderDialog();
    fireEvent.change(screen.getByLabelText('Amount'), { target: { value: '2000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Split payment' }));
    const amounts = screen.getAllByLabelText('Amount');
    expect(amounts[1]).toHaveValue('1245.00');

    fireEvent.change(amounts[1]!, { target: { value: '2000' } });
    expect(screen.getByText('More than is due by')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Take/ })).toBeDisabled();

    fireEvent.change(amounts[1]!, { target: { value: '1245' } });
    fireEvent.click(screen.getByRole('button', { name: /Take/ }));
    expect(onSubmit).toHaveBeenCalledWith([
      { methodId: 'cash', amount: '2000' },
      { methodId: 'card', amount: '1245' },
    ]);
  });
});
