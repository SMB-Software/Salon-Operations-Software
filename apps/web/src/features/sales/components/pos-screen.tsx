'use client';

import {
  type Appointment,
  type CheckoutQueueEntry,
  compareMoney,
  type CustomerMembership,
  type CustomerPackage,
  type CustomerPackageItem,
  type Discount,
  type Invoice,
  isMoney,
  subtractMoney,
  sumMoney,
} from '@salon/shared';
import {
  CalendarCheck,
  CheckCircle2,
  Gift,
  Minus,
  PackagePlus,
  Plus,
  Printer,
  Search,
  ShoppingBag,
  ShoppingCart,
  Trash2,
  X,
} from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useDeferredValue, useMemo, useState } from 'react';
import { EmptyState } from '@/components/shared/empty-state';
import { FormAlert } from '@/components/shared/form-alert';
import { PageHeader } from '@/components/shared/page-header';
import { QueryError } from '@/components/shared/query-error';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { NativeSelect } from '@/components/ui/native-select';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useAppointment } from '@/features/appointments/api/use-appointments';
import { useCustomers } from '@/features/customers/api/use-customers';
import { useEmployees } from '@/features/employees/api/use-employees';
import { useRetailProducts } from '@/features/inventory/api/use-inventory';
import { useBookableServices } from '@/features/services/api/use-services';
import { ApiError } from '@/lib/api-client';
import { formatDateTime, formatMoney } from '@/lib/format';
import { errorMessage } from '@/lib/form-errors';
import { useFormatContext, useWorkingBranch } from '@/lib/session';
import { usePermission } from '@/stores/session-store';
import {
  newIdempotencyKey,
  type PaymentInput,
  useCheckout,
  useCheckoutQueue,
  useCheckoutSettings,
  useCurrentDrawer,
} from '../api/use-sales';
import {
  type Cart,
  EMPTY_CART,
  lineKey,
  needsClient,
  payInstead,
  priceCart,
  tipTotal,
  toCheckoutItems,
  withSession,
} from '../lib/cart';
import { useUsableDeposits } from '@/features/online-booking/api/use-online-booking';
import { PaymentDialog } from './payment-dialog';
import { BenefitsForSale, ClientBenefitsPanel, useClientBenefits } from './pos-benefits';
import { formatVoucherCode } from './sales-badges';

interface Client {
  id: string;
  fullName: string;
}

/**
 * Point of sale (tablet-first): pick an appointment that is ready to pay or
 * build a walk-in cart, then charge. The invoice is issued on charge.
 */
export function PosScreen() {
  const branch = useWorkingBranch();
  const ctx = useFormatContext();
  const fmt = (amount: string) => formatMoney(amount, ctx);
  const settings = useCheckoutSettings(branch?.id ?? null);
  const queue = useCheckoutQueue(branch?.id ?? null);
  const drawer = useCurrentDrawer(branch?.id ?? null);
  const canDiscount = usePermission('sales.discount');
  const checkout = useCheckout();

  const [cart, setCart] = useState<Cart>(EMPTY_CART);
  const [appointment, setAppointment] = useState<CheckoutQueueEntry | null>(null);
  const [client, setClient] = useState<Client | null>(null);
  const [guestName, setGuestName] = useState('');
  const [paying, setPaying] = useState<{ key: string } | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [done, setDone] = useState<Invoice | null>(null);

  // /pos?appointment=<id> (from the appointment sheet) loads that visit once.
  const requested = useSearchParams().get('appointment');
  const [loadedRequest, setLoadedRequest] = useState<string | null>(null);

  const benefits = useClientBenefits(client?.id ?? null);
  // The client's paid online deposits (Phase 9), offered as a payment method.
  const deposits = useUsableDeposits(client?.id ?? null, Boolean(paying));
  const memberRate = benefits.membership?.discountRate ?? null;
  const pricing = useMemo(
    () => (settings.data ? priceCart(cart, settings.data, memberRate) : null),
    [cart, settings.data, memberRate],
  );
  const services = useBookableServices(branch?.id ?? null);
  const tips = tipTotal(cart);
  const toCollect = pricing?.ok ? sumMoney([pricing.result.total, tips]) : null;

  function reset() {
    setCart(EMPTY_CART);
    setAppointment(null);
    setClient(null);
    setGuestName('');
    setFailure(null);
  }

  function loadAppointment(entry: CheckoutQueueEntry) {
    setDone(null);
    setFailure(null);
    setAppointment(entry);
    setClient(entry.customer ? { id: entry.customer.id, fullName: entry.customer.fullName } : null);
    setGuestName(entry.guestName ?? '');
    setCart({
      ...EMPTY_CART,
      lines: entry.lines.map((l) => ({
        key: lineKey(),
        type: 'SERVICE',
        description: l.serviceName,
        unitPrice: l.price,
        quantity: 1,
        serviceId: l.serviceId,
        appointmentLineId: l.appointmentLineId,
        employeeId: l.employeeId,
        discount: null,
      })),
    });
  }

  // Not in today's queue (another day): read the appointment itself.
  const inQueue = queue.data?.some((e) => e.appointmentId === requested) ?? true;
  const requestedAppointment = useAppointment(
    requested && loadedRequest !== requested && !inQueue ? requested : null,
  );
  // Adjusting state while rendering (not in an effect): load the requested visit once.
  if (requested && loadedRequest !== requested && queue.data) {
    const queued = queue.data.find((e) => e.appointmentId === requested);
    const fetched = requestedAppointment.data;
    if (queued) {
      setLoadedRequest(requested);
      loadAppointment(queued);
    } else if (fetched) {
      setLoadedRequest(requested);
      const entry = toQueueEntry(fetched);
      if (entry) loadAppointment(entry);
      else setFailure('This appointment is not ready to pay: check the client in first.');
    } else if (requestedAppointment.isError) {
      setLoadedRequest(requested);
      setFailure(errorMessage(requestedAppointment.error));
    }
  }

  const update = (patch: Partial<Cart>) => {
    setDone(null);
    setCart((c) => ({ ...c, ...patch }));
  };

  /** Package sessions belong to the client: a different client pays for them again. */
  const chooseClient = (next: Client | null) => {
    if (next?.id !== client?.id) {
      setCart((c) => ({ ...c, lines: c.lines.map(payInstead) }));
    }
    setClient(next);
  };

  /** Uses a session on the first matching service in the cart, or adds the service. */
  const redeemSession = (pkg: CustomerPackage, item: CustomerPackageItem) => {
    const session = { customerPackageItemId: item.id, packageName: pkg.name };
    const match = cart.lines.find(
      (l) =>
        l.type === 'SERVICE' && l.serviceId === item.serviceId && !l.session && l.quantity === 1,
    );
    if (match) {
      update({ lines: cart.lines.map((l) => (l.key === match.key ? withSession(l, session) : l)) });
      return;
    }
    const listPrice = services.data?.find((s) => s.id === item.serviceId)?.price ?? '0.00';
    update({
      lines: [
        ...cart.lines,
        {
          key: lineKey(),
          type: 'SERVICE',
          description: item.serviceName,
          unitPrice: '0.00',
          quantity: 1,
          serviceId: item.serviceId,
          employeeId: null,
          discount: null,
          session: { ...session, listPrice },
        },
      ],
    });
  };

  const charge = (payments: PaymentInput[]) => {
    if (!branch || !paying || !pricing?.ok) return;
    setFailure(null);
    checkout.mutate(
      {
        key: paying.key,
        branchId: branch.id,
        ...(appointment ? { appointmentId: appointment.appointmentId } : {}),
        customerId: client?.id ?? null,
        guestName: client ? null : guestName.trim() || null,
        items: toCheckoutItems(cart),
        ...(cart.discount && pricing.result.invoiceDiscountAmount !== '0.00'
          ? { discount: cart.discount, discountReason: cart.discountReason.trim() || null }
          : {}),
        tips: cart.tips.filter((t) => t.employeeId && isMoney(t.amount) && Number(t.amount) > 0),
        payments,
        expectedTotal: pricing.result.total,
      },
      {
        onSuccess: (invoice) => {
          setPaying(null);
          reset();
          setDone(invoice);
        },
        onError: (error) => {
          setFailure(errorMessage(error));
          // A price change: close the dialog so the cart shows the new total.
          if (error instanceof ApiError && error.reason === 'TOTAL_CHANGED') {
            setPaying(null);
            void settings.refetch();
          }
        },
      },
    );
  };

  if (!branch) {
    return (
      <EmptyState
        icon={ShoppingCart}
        title="No branch to sell from"
        description="Ask an owner to give you access to a branch."
      />
    );
  }
  if (settings.isError) {
    return <QueryError error={settings.error} onRetry={() => void settings.refetch()} />;
  }

  const empty = cart.lines.length === 0;
  const drawerClosed = drawer.data === null;

  return (
    <div className="space-y-6 pb-24 lg:pb-0">
      <PageHeader
        title="Point of sale"
        description={`${branch.name} · ${ctx.currency}`}
        actions={
          <Button variant="outline" asChild>
            <Link href="/sales">Invoices</Link>
          </Button>
        }
      />

      {drawerClosed && (
        <FormAlert tone="info">
          The cash drawer is closed: card and other payments work, cash needs an open drawer.{' '}
          <Link href="/sales/cash-drawer" className="font-medium underline">
            Open the drawer
          </Link>
        </FormAlert>
      )}

      {done && <SaleDone invoice={done} onClose={() => setDone(null)} />}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_26rem]">
        <ItemPicker
          branchId={branch.id}
          clientChosen={Boolean(client)}
          queue={queue}
          activeAppointmentId={appointment?.appointmentId ?? null}
          onAppointment={loadAppointment}
          onAdd={(line) => update({ lines: [...cart.lines, { key: lineKey(), ...line }] })}
        />

        <Card className="gap-4 lg:sticky lg:top-20 lg:self-start">
          <CardHeader className="flex flex-row items-center justify-between gap-2">
            <CardTitle className="text-lg">
              {appointment ? 'Appointment checkout' : 'Sale'}
            </CardTitle>
            {!empty && (
              <Button variant="ghost" size="sm" onClick={reset}>
                <X aria-hidden />
                Clear
              </Button>
            )}
          </CardHeader>
          <CardContent className="space-y-4">
            <ClientField
              client={client}
              guestName={guestName}
              locked={Boolean(appointment)}
              onClient={chooseClient}
              onGuestName={setGuestName}
            />
            {client && (
              <ClientBenefitsPanel benefits={benefits} cart={cart} onUse={redeemSession} />
            )}

            {empty ? (
              <p className="rounded-lg border border-dashed px-4 py-8 text-center text-sm text-muted-foreground">
                Pick an appointment ready to pay, or add services and items.
              </p>
            ) : (
              <CartLines
                branchId={branch.id}
                cart={cart}
                fixed={Boolean(appointment)}
                pricing={pricing?.ok ? pricing.result : null}
                onChange={(lines) => update({ lines })}
              />
            )}

            {!empty && canDiscount && (
              <DiscountField
                discount={cart.discount}
                reason={cart.discountReason}
                onChange={(discount, discountReason) => update({ discount, discountReason })}
              />
            )}
            {!empty && (
              <TipsField
                branchId={branch.id}
                tips={cart.tips}
                onChange={(tips) => update({ tips })}
              />
            )}

            {pricing && !pricing.ok && !empty && <FormAlert>{pricing.message}</FormAlert>}
            {!client && needsClient(cart) && (
              <FormAlert tone="info">
                Packages, memberships and package sessions belong to a client: choose the client.
              </FormAlert>
            )}
            {!empty && pricing?.ok && (
              <Totals
                result={pricing.result}
                tips={tips}
                toCollect={toCollect!}
                serviceChargeRate={settings.data?.serviceChargeRate ?? null}
                pricesIncludeTax={settings.data?.pricesIncludeTax ?? false}
                membership={benefits.membership}
              />
            )}
            {failure && !paying && <FormAlert>{failure}</FormAlert>}

            <div className="fixed inset-x-0 bottom-0 z-20 border-t bg-background/95 p-3 backdrop-blur lg:static lg:border-0 lg:bg-transparent lg:p-0">
              <Button
                size="lg"
                className="w-full"
                disabled={empty || !pricing?.ok || (!client && needsClient(cart))}
                onClick={() => {
                  setFailure(null);
                  setPaying({ key: newIdempotencyKey() });
                }}
              >
                {toCollect ? `Charge ${fmt(toCollect)}` : 'Charge'}
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>

      {paying && toCollect && settings.data && (
        <PaymentDialog
          title={client?.fullName ?? (guestName.trim() || 'Walk-in sale')}
          due={toCollect}
          methods={settings.data.paymentMethods}
          points={benefits.points}
          deposits={deposits.data ?? null}
          pending={checkout.isPending}
          error={failure}
          onSubmit={charge}
          onClose={() => setPaying(null)}
        />
      )}
    </div>
  );
}

// -----------------------------------------------------------------------------

function SaleDone({ invoice, onClose }: { invoice: Invoice; onClose: () => void }) {
  const ctx = useFormatContext();
  const change = sumMoney(invoice.payments.map((p) => p.changeAmount ?? '0'));
  const vouchers = invoice.items.flatMap((i) => (i.giftVoucher ? [i.giftVoucher.code] : []));
  return (
    <Card className="border-success/40 bg-success/5" role="status">
      <CardContent className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <CheckCircle2 className="mt-0.5 size-6 shrink-0 text-success" aria-hidden />
          <div className="space-y-1">
            <p className="font-semibold">
              {invoice.status === 'PAID' ? 'Paid' : 'Invoice issued'} · {invoice.number}
            </p>
            <p className="text-sm text-muted-foreground">
              Total {formatMoney(invoice.total, ctx)}
              {invoice.status !== 'PAID' &&
                ` · balance due ${formatMoney(invoice.balanceDue, ctx)}`}
            </p>
            {compareMoney(change, '0') > 0 && (
              <p className="text-lg font-semibold">Change: {formatMoney(change, ctx)}</p>
            )}
            {vouchers.map((code) => (
              <p key={code} className="text-sm">
                Gift voucher{' '}
                <span className="font-mono font-semibold">{formatVoucherCode(code)}</span>
              </p>
            ))}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button asChild>
            <Link href={`/sales/invoices/${invoice.id}/receipt`} target="_blank">
              <Printer aria-hidden />
              Print receipt
            </Link>
          </Button>
          <Button variant="outline" asChild>
            <Link href={`/sales/invoices/${invoice.id}`}>View invoice</Link>
          </Button>
          <Button variant="ghost" onClick={onClose}>
            New sale
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

function ItemPicker({
  branchId,
  clientChosen,
  queue,
  activeAppointmentId,
  onAppointment,
  onAdd,
}: {
  branchId: string;
  clientChosen: boolean;
  queue: ReturnType<typeof useCheckoutQueue>;
  activeAppointmentId: string | null;
  onAppointment: (entry: CheckoutQueueEntry) => void;
  onAdd: (line: Omit<Cart['lines'][number], 'key'>) => void;
}) {
  const ctx = useFormatContext();
  const services = useBookableServices(branchId);
  const [search, setSearch] = useState('');
  const q = useDeferredValue(search.trim().toLowerCase());
  const shown = services.data?.filter((s) => s.name.toLowerCase().includes(q)) ?? [];
  const waiting = queue.data?.length ?? 0;

  return (
    <Tabs defaultValue="queue" className="gap-4">
      <TabsList className="w-full sm:w-auto">
        <TabsTrigger value="queue">
          Ready to pay
          {waiting > 0 && (
            <Badge variant="secondary" className="ml-1.5">
              {waiting}
            </Badge>
          )}
        </TabsTrigger>
        <TabsTrigger value="services">Services</TabsTrigger>
        <TabsTrigger value="products">Products</TabsTrigger>
        <TabsTrigger value="packages">Packages</TabsTrigger>
        <TabsTrigger value="other">Other</TabsTrigger>
      </TabsList>

      <TabsContent value="queue">
        {queue.isError ? (
          <QueryError error={queue.error} onRetry={() => void queue.refetch()} />
        ) : !queue.data ? (
          <Skeleton className="h-40 w-full" />
        ) : queue.data.length === 0 ? (
          <EmptyState
            icon={CalendarCheck}
            title="No one waiting to pay"
            description="Checked-in and finished appointments of today appear here."
          />
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2">
            {queue.data.map((entry) => (
              <li key={entry.appointmentId}>
                <button
                  type="button"
                  onClick={() => onAppointment(entry)}
                  aria-pressed={entry.appointmentId === activeAppointmentId}
                  className="flex min-h-24 w-full flex-col gap-1 rounded-xl border bg-card p-4 text-left transition-colors hover:bg-accent aria-pressed:border-primary aria-pressed:bg-accent"
                >
                  <span className="flex w-full items-center justify-between gap-2">
                    <span className="font-medium">
                      {entry.customer?.fullName ?? entry.guestName ?? 'Guest'}
                    </span>
                    <span className="font-semibold tabular-nums">
                      {formatMoney(entry.total, ctx)}
                    </span>
                  </span>
                  <span className="text-sm text-muted-foreground">
                    {formatDateTime(entry.startsAt, ctx, { timeStyle: 'short' })} ·{' '}
                    {entry.lines.map((l) => l.serviceName).join(', ')}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </TabsContent>

      <TabsContent value="services" className="space-y-3">
        <div className="relative">
          <Search
            className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden
          />
          <Input
            aria-label="Search services"
            placeholder="Search services"
            className="pl-9"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        {services.isError ? (
          <QueryError error={services.error} onRetry={() => void services.refetch()} />
        ) : !services.data ? (
          <Skeleton className="h-40 w-full" />
        ) : shown.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">No services found.</p>
        ) : (
          <ul className="grid grid-cols-2 gap-3 xl:grid-cols-3">
            {shown.map((service) => (
              <li key={service.id}>
                <button
                  type="button"
                  onClick={() =>
                    onAdd({
                      type: 'SERVICE',
                      description: service.name,
                      unitPrice: service.price,
                      quantity: 1,
                      serviceId: service.id,
                      employeeId: null,
                      discount: null,
                    })
                  }
                  className="flex min-h-20 w-full flex-col justify-between gap-1 rounded-xl border bg-card p-3 text-left transition-colors hover:bg-accent"
                >
                  <span className="text-sm font-medium">{service.name}</span>
                  <span className="text-sm text-muted-foreground tabular-nums">
                    {formatMoney(service.price, ctx)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </TabsContent>

      <TabsContent value="products" className="space-y-3">
        <ProductsForSale branchId={branchId} onAdd={onAdd} />
      </TabsContent>

      <TabsContent value="packages">
        <BenefitsForSale clientChosen={clientChosen} onAdd={onAdd} />
      </TabsContent>

      <TabsContent value="other" className="grid gap-4 md:grid-cols-2">
        <CustomItemForm onAdd={onAdd} />
        <VoucherSaleForm onAdd={onAdd} />
      </TabsContent>
    </Tabs>
  );
}

/** Retail products with what the branch holds (Phase 6). */
function ProductsForSale({
  branchId,
  onAdd,
}: {
  branchId: string;
  onAdd: (line: Omit<Cart['lines'][number], 'key'>) => void;
}) {
  const ctx = useFormatContext();
  const products = useRetailProducts(branchId);
  const [search, setSearch] = useState('');
  const q = useDeferredValue(search.trim().toLowerCase());
  const shown =
    products.data?.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.sku?.toLowerCase().includes(q) ||
        (q.length > 0 && p.barcode === q),
    ) ?? [];

  return (
    <>
      <div className="relative">
        <Search
          className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
          aria-hidden
        />
        <Input
          aria-label="Search products"
          placeholder="Search by name, code or barcode"
          className="pl-9"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>
      {products.isError ? (
        <QueryError error={products.error} onRetry={() => void products.refetch()} />
      ) : !products.data ? (
        <Skeleton className="h-40 w-full" />
      ) : products.data.length === 0 ? (
        <EmptyState
          icon={ShoppingBag}
          title="No products for sale"
          description="Retail products added under Inventory appear here."
        />
      ) : shown.length === 0 ? (
        <p className="py-6 text-center text-sm text-muted-foreground">No products found.</p>
      ) : (
        <ul className="grid grid-cols-2 gap-3 xl:grid-cols-3">
          {shown.map((product) => {
            const out = Number(product.onHand) <= 0;
            return (
              <li key={product.id}>
                <button
                  type="button"
                  onClick={() =>
                    onAdd({
                      type: 'PRODUCT',
                      description: product.name,
                      unitPrice: product.retailPrice,
                      quantity: 1,
                      productId: product.id,
                      employeeId: null,
                      discount: null,
                    })
                  }
                  className="flex min-h-20 w-full flex-col justify-between gap-1 rounded-xl border bg-card p-3 text-left transition-colors hover:bg-accent"
                >
                  <span className="text-sm font-medium">{product.name}</span>
                  <span className="flex items-center justify-between gap-2 text-sm text-muted-foreground tabular-nums">
                    {formatMoney(product.retailPrice, ctx)}
                    {out ? (
                      <Badge variant="warning">Out of stock</Badge>
                    ) : (
                      <span className="text-xs">{product.onHand} left</span>
                    )}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}

function CustomItemForm({ onAdd }: { onAdd: (line: Omit<Cart['lines'][number], 'key'>) => void }) {
  const [name, setName] = useState('');
  const [price, setPrice] = useState('');
  const valid = name.trim().length > 0 && isMoney(price);
  return (
    <form
      className="space-y-3 rounded-xl border bg-card p-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (!valid) return;
        onAdd({
          type: 'CUSTOM',
          description: name.trim(),
          unitPrice: price,
          quantity: 1,
          employeeId: null,
          discount: null,
        });
        setName('');
        setPrice('');
      }}
    >
      <h3 className="flex items-center gap-2 font-medium">
        <PackagePlus className="size-4" aria-hidden />
        Custom item
      </h3>
      <div className="space-y-1.5">
        <Label htmlFor="custom-name">Description</Label>
        <Input
          id="custom-name"
          maxLength={200}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="custom-price">Price</Label>
        <Input
          id="custom-price"
          inputMode="decimal"
          value={price}
          onChange={(e) => setPrice(e.target.value.trim())}
        />
      </div>
      <Button type="submit" variant="outline" className="w-full" disabled={!valid}>
        Add to sale
      </Button>
    </form>
  );
}

function VoucherSaleForm({ onAdd }: { onAdd: (line: Omit<Cart['lines'][number], 'key'>) => void }) {
  const [amount, setAmount] = useState('');
  const [recipient, setRecipient] = useState('');
  const [expiresOn, setExpiresOn] = useState('');
  const valid = isMoney(amount) && Number(amount) > 0;
  return (
    <form
      className="space-y-3 rounded-xl border bg-card p-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (!valid) return;
        onAdd({
          type: 'GIFT_VOUCHER',
          description: 'Gift voucher',
          unitPrice: amount,
          quantity: 1,
          employeeId: null,
          discount: null,
          recipientName: recipient.trim() || null,
          expiresOn: expiresOn || null,
        });
        setAmount('');
        setRecipient('');
        setExpiresOn('');
      }}
    >
      <h3 className="flex items-center gap-2 font-medium">
        <Gift className="size-4" aria-hidden />
        Gift voucher
      </h3>
      <div className="space-y-1.5">
        <Label htmlFor="voucher-amount">Value</Label>
        <Input
          id="voucher-amount"
          inputMode="decimal"
          value={amount}
          onChange={(e) => setAmount(e.target.value.trim())}
        />
      </div>
      <div className="grid grid-cols-2 gap-2">
        <div className="space-y-1.5">
          <Label htmlFor="voucher-recipient">For (optional)</Label>
          <Input
            id="voucher-recipient"
            maxLength={150}
            value={recipient}
            onChange={(e) => setRecipient(e.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="voucher-expiry">Expires (optional)</Label>
          <Input
            id="voucher-expiry"
            type="date"
            value={expiresOn}
            onChange={(e) => setExpiresOn(e.target.value)}
          />
        </div>
      </div>
      <Button type="submit" variant="outline" className="w-full" disabled={!valid}>
        Add voucher
      </Button>
    </form>
  );
}

function ClientField({
  client,
  guestName,
  locked,
  onClient,
  onGuestName,
}: {
  client: Client | null;
  guestName: string;
  locked: boolean;
  onClient: (client: Client | null) => void;
  onGuestName: (name: string) => void;
}) {
  const canSearch = usePermission('customers.view');
  const [search, setSearch] = useState('');
  const q = useDeferredValue(search.trim());
  const results = useCustomers({ search: q, pageSize: 5 }, { enabled: canSearch && q.length >= 2 });

  if (client) {
    return (
      <div className="flex items-center gap-3 rounded-lg border bg-accent/40 px-3 py-2">
        <p className="min-w-0 flex-1 truncate font-medium">{client.fullName}</p>
        {!locked && (
          <Button variant="ghost" size="sm" onClick={() => onClient(null)}>
            Change
          </Button>
        )}
      </div>
    );
  }
  if (locked) {
    return <p className="text-sm font-medium">{guestName || 'Guest'}</p>;
  }
  return (
    <div className="space-y-2">
      {canSearch && (
        <>
          <Label htmlFor="pos-client">Client (optional)</Label>
          <div className="relative">
            <Search
              className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden
            />
            <Input
              id="pos-client"
              autoComplete="off"
              placeholder="Name or mobile number"
              className="pl-9"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          {q.length >= 2 && (
            <ul className="space-y-1" aria-label="Matching clients">
              {results.data?.items.map((c) => (
                <li key={c.id}>
                  <button
                    type="button"
                    className="w-full rounded-md border px-3 py-2 text-left text-sm hover:bg-accent"
                    onClick={() => {
                      onClient({ id: c.id, fullName: c.fullName });
                      setSearch('');
                    }}
                  >
                    {c.fullName}
                  </button>
                </li>
              ))}
              {results.data?.items.length === 0 && (
                <li className="px-1 text-sm text-muted-foreground">No client found.</li>
              )}
            </ul>
          )}
        </>
      )}
      <Input
        aria-label="Guest name (optional)"
        placeholder="Or a guest name (optional)"
        maxLength={150}
        value={guestName}
        onChange={(e) => onGuestName(e.target.value)}
      />
    </div>
  );
}

function CartLines({
  branchId,
  cart,
  fixed,
  pricing,
  onChange,
}: {
  branchId: string;
  cart: Cart;
  /** Appointment lines: the booked services stay (staff can still be changed). */
  fixed: boolean;
  pricing: { lines: { lineTotal: string; memberDiscountAmount: string }[] } | null;
  onChange: (lines: Cart['lines']) => void;
}) {
  const ctx = useFormatContext();
  const staff = useEmployees({ branchId, status: 'ACTIVE' });
  const set = (key: string, patch: Partial<Cart['lines'][number]>) =>
    onChange(cart.lines.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  return (
    <ul className="divide-y rounded-lg border" aria-label="Items">
      {cart.lines.map((line, index) => {
        const fromAppointment = Boolean(line.appointmentLineId);
        const worked = line.type === 'SERVICE' || line.type === 'CUSTOM' || line.type === 'PRODUCT';
        const member = pricing?.lines[index]?.memberDiscountAmount ?? '0.00';
        return (
          <li key={line.key} className="space-y-2 p-3">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="font-medium">{line.description}</p>
                <p className="text-xs text-muted-foreground tabular-nums">
                  {line.quantity} × {formatMoney(line.unitPrice, ctx)}
                  {line.type === 'GIFT_VOUCHER' && line.recipientName
                    ? ` · for ${line.recipientName}`
                    : ''}
                </p>
                {line.session && (
                  <p className="text-xs font-medium text-primary">
                    Package session · {line.session.packageName}
                  </p>
                )}
                {member !== '0.00' && (
                  <p className="text-xs text-muted-foreground tabular-nums">
                    Member discount −{formatMoney(member, ctx)}
                  </p>
                )}
              </div>
              <p className="shrink-0 font-medium tabular-nums">
                {pricing?.lines[index] ? formatMoney(pricing.lines[index].lineTotal, ctx) : '—'}
              </p>
            </div>
            <div className="flex items-center gap-2">
              {worked && (
                <NativeSelect
                  aria-label={`Who did ${line.description}`}
                  className="min-w-0 flex-1"
                  value={line.employeeId ?? ''}
                  onChange={(e) => set(line.key, { employeeId: e.target.value || null })}
                >
                  <option value="">{line.type === 'SERVICE' ? 'Staff…' : 'No staff'}</option>
                  {staff.data?.items.map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.fullName}
                    </option>
                  ))}
                </NativeSelect>
              )}
              {worked && !fromAppointment && !line.session && (
                <div className="flex items-center">
                  <Button
                    variant="outline"
                    size="icon-sm"
                    aria-label={`Fewer ${line.description}`}
                    disabled={line.quantity <= 1}
                    onClick={() => set(line.key, { quantity: line.quantity - 1 })}
                  >
                    <Minus />
                  </Button>
                  <span className="w-8 text-center text-sm tabular-nums">{line.quantity}</span>
                  <Button
                    variant="outline"
                    size="icon-sm"
                    aria-label={`More ${line.description}`}
                    disabled={line.quantity >= 99}
                    onClick={() => set(line.key, { quantity: line.quantity + 1 })}
                  >
                    <Plus />
                  </Button>
                </div>
              )}
              {line.session && (
                <Button variant="outline" size="sm" onClick={() => set(line.key, payInstead(line))}>
                  Pay instead
                </Button>
              )}
              {!(fixed && fromAppointment) && (
                <Button
                  variant="ghost"
                  size="icon-sm"
                  className="ml-auto"
                  aria-label={`Remove ${line.description}`}
                  onClick={() => onChange(cart.lines.filter((l) => l.key !== line.key))}
                >
                  <Trash2 />
                </Button>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function DiscountField({
  discount,
  reason,
  onChange,
}: {
  discount: Discount | null;
  reason: string;
  onChange: (discount: Discount | null, reason: string) => void;
}) {
  const [open, setOpen] = useState(Boolean(discount));
  if (!open) {
    return (
      <Button variant="link" size="sm" className="px-0" onClick={() => setOpen(true)}>
        Add a discount
      </Button>
    );
  }
  return (
    <fieldset className="space-y-2 rounded-lg border p-3">
      <legend className="px-1 text-sm font-medium">Discount on the sale</legend>
      <div className="grid grid-cols-[7rem_1fr_auto] gap-2">
        <NativeSelect
          aria-label="Discount type"
          value={discount?.type ?? 'PERCENT'}
          onChange={(e) =>
            onChange(
              { type: e.target.value as Discount['type'], value: discount?.value ?? '' },
              reason,
            )
          }
        >
          <option value="PERCENT">%</option>
          <option value="AMOUNT">Amount</option>
        </NativeSelect>
        <Input
          aria-label="Discount"
          inputMode="decimal"
          value={discount?.value ?? ''}
          onChange={(e) =>
            onChange({ type: discount?.type ?? 'PERCENT', value: e.target.value.trim() }, reason)
          }
        />
        <Button
          variant="ghost"
          size="icon"
          aria-label="Remove discount"
          onClick={() => {
            onChange(null, '');
            setOpen(false);
          }}
        >
          <X />
        </Button>
      </div>
      <Input
        aria-label="Reason for the discount"
        placeholder="Reason (kept in the audit log)"
        maxLength={255}
        value={reason}
        onChange={(e) => onChange(discount, e.target.value)}
      />
    </fieldset>
  );
}

function TipsField({
  branchId,
  tips,
  onChange,
}: {
  branchId: string;
  tips: Cart['tips'];
  onChange: (tips: Cart['tips']) => void;
}) {
  const staff = useEmployees({ branchId, status: 'ACTIVE' });
  if (tips.length === 0) {
    return (
      <Button
        variant="link"
        size="sm"
        className="px-0"
        onClick={() => onChange([{ employeeId: '', amount: '' }])}
      >
        Add a tip
      </Button>
    );
  }
  return (
    <fieldset className="space-y-2 rounded-lg border p-3">
      <legend className="px-1 text-sm font-medium">Tips</legend>
      {tips.map((tip, index) => (
        <div key={index} className="grid grid-cols-[1fr_7rem_auto] gap-2">
          <NativeSelect
            aria-label={`Tip ${index + 1}: staff`}
            value={tip.employeeId}
            onChange={(e) =>
              onChange(tips.map((t, i) => (i === index ? { ...t, employeeId: e.target.value } : t)))
            }
          >
            <option value="">Staff…</option>
            {staff.data?.items.map((e) => (
              <option key={e.id} value={e.id}>
                {e.fullName}
              </option>
            ))}
          </NativeSelect>
          <Input
            aria-label={`Tip ${index + 1}: amount`}
            inputMode="decimal"
            value={tip.amount}
            onChange={(e) =>
              onChange(
                tips.map((t, i) => (i === index ? { ...t, amount: e.target.value.trim() } : t)),
              )
            }
          />
          <Button
            variant="ghost"
            size="icon"
            aria-label={`Remove tip ${index + 1}`}
            onClick={() => onChange(tips.filter((_, i) => i !== index))}
          >
            <X />
          </Button>
        </div>
      ))}
      <Button
        variant="ghost"
        size="sm"
        onClick={() => onChange([...tips, { employeeId: '', amount: '' }])}
      >
        <Plus aria-hidden />
        Another tip
      </Button>
    </fieldset>
  );
}

function Totals({
  result,
  tips,
  toCollect,
  serviceChargeRate,
  pricesIncludeTax,
  membership,
}: {
  result: NonNullable<ReturnType<typeof priceCart>['result']>;
  tips: string;
  toCollect: string;
  serviceChargeRate: string | null;
  pricesIncludeTax: boolean;
  membership: CustomerMembership | null;
}) {
  const ctx = useFormatContext();
  const fmt = (amount: string) => formatMoney(amount, ctx);
  const rows: [string, string][] = [['Subtotal', result.subtotal]];
  const otherDiscount = subtractMoney(result.discountTotal, result.memberDiscountTotal);
  if (result.memberDiscountTotal !== '0.00') {
    rows.push([
      `${membership?.planName ?? 'Member'} discount (${Number(membership?.discountRate ?? 0)}%)`,
      `-${result.memberDiscountTotal}`,
    ]);
  }
  if (otherDiscount !== '0.00') rows.push(['Discount', `-${otherDiscount}`]);
  if (pricesIncludeTax || result.discountTotal !== '0.00') rows.push(['Net', result.netTotal]);
  if (result.serviceChargeTotal !== '0.00') {
    rows.push([`Service charge (${Number(serviceChargeRate ?? 0)}%)`, result.serviceChargeTotal]);
  }
  for (const tax of result.taxSummary) {
    rows.push([`${tax.name} (${Number(tax.rate)}%)`, tax.amount]);
  }
  return (
    <dl className="space-y-1 text-sm">
      {rows.map(([label, amount]) => (
        <div key={label} className="flex justify-between gap-2">
          <dt className="text-muted-foreground">{label}</dt>
          <dd className="tabular-nums">
            {amount.startsWith('-') ? `−${fmt(amount.slice(1))}` : fmt(amount)}
          </dd>
        </div>
      ))}
      <div className="flex justify-between gap-2 border-t pt-2 text-base font-semibold">
        <dt>Total</dt>
        <dd className="tabular-nums">{fmt(result.total)}</dd>
      </div>
      {compareMoney(tips, '0') > 0 && (
        <>
          <div className="flex justify-between gap-2">
            <dt className="text-muted-foreground">Tips</dt>
            <dd className="tabular-nums">{fmt(tips)}</dd>
          </div>
          <div className="flex justify-between gap-2 font-semibold">
            <dt>To collect</dt>
            <dd className="tabular-nums">{fmt(toCollect)}</dd>
          </div>
        </>
      )}
      {pricesIncludeTax && <p className="text-xs text-muted-foreground">Prices include tax.</p>}
    </dl>
  );
}

const READY = ['CHECKED_IN', 'IN_SERVICE', 'COMPLETED'] as const;

/** An appointment as the checkout queue lists it; null when it can't be checked out. */
function toQueueEntry(a: Appointment): CheckoutQueueEntry | null {
  const status = READY.find((s) => s === a.status);
  if (!status) return null;
  return {
    appointmentId: a.id,
    status,
    startsAt: a.startsAt,
    customer: a.customer
      ? {
          id: a.customer.id,
          fullName: a.customer.fullName,
          phone: a.customer.phone,
          email: a.customer.email,
        }
      : null,
    guestName: a.guestName,
    lines: a.lines.map((l) => ({
      appointmentLineId: l.id,
      serviceId: l.serviceId,
      serviceName: l.serviceName,
      employeeId: l.employeeId,
      employeeName: l.employeeName,
      price: l.price,
    })),
    total: a.total,
  };
}
