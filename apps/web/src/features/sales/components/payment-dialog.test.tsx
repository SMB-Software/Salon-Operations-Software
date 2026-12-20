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

  it('offers points only with the client points, in whole points up to the balance', () => {
    const withPoints: PaymentMethod[] = [
      ...methods,
      { id: 'pts', name: 'Loyalty points', type: 'LOYALTY_POINTS', isActive: true, sortOrder: 9 },
    ];
    const onSubmit = vi.fn();
    const { unmount } = renderWithProviders(
      <PaymentDialog
        title="Sale"
        due="3245.00"
        methods={withPoints}
        pending={false}
        error={null}
        onSubmit={onSubmit}
        onClose={() => undefined}
      />,
    );
    expect(screen.queryByRole('option', { name: 'Loyalty points' })).not.toBeInTheDocument();
    unmount();

    renderWithProviders(
      <PaymentDialog
        title="Sale"
        due="3245.00"
        methods={withPoints}
        points={{ balance: 120, pointValue: '1.00', minRedeemPoints: 0 }}
        pending={false}
        error={null}
        onSubmit={onSubmit}
        onClose={() => undefined}
      />,
    );
    fireEvent.change(screen.getByLabelText('Method'), { target: { value: 'pts' } });
    expect(screen.getByText('The client has 120 points')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Amount'), { target: { value: '20.50' } });
    expect(screen.getByText(/Points pay in steps of/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Use the most' }));
    expect(screen.getByLabelText('Amount')).toHaveValue('120.00');

    fireEvent.click(screen.getByRole('button', { name: 'Split payment' }));
    fireEvent.click(screen.getByRole('button', { name: /Take/ }));
    expect(onSubmit).toHaveBeenCalledWith([
      { methodId: 'pts', amount: '120.00' },
      { methodId: 'card', amount: '3125.00' },
    ]);
  });
});
