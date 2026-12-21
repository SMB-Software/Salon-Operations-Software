'use client';

import {
  isMoney,
  isNonNegativeQuantity,
  type Product,
  type ProductCategory,
  SUGGESTED_PRODUCT_UNITS,
} from '@salon/shared';
import { Loader2, Package, Pencil, Plus, Tags, Trash2 } from 'lucide-react';
import { useDeferredValue, useState } from 'react';
import { toast } from 'sonner';
import { ConfirmDialog } from '@/components/shared/confirm-dialog';
import { EmptyState } from '@/components/shared/empty-state';
import { FormAlert } from '@/components/shared/form-alert';
import { FormField } from '@/components/shared/form-field';
import { PageHeader } from '@/components/shared/page-header';
import { QueryError } from '@/components/shared/query-error';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { NativeSelect } from '@/components/ui/native-select';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { formatMoney } from '@/lib/format';
import { errorMessage } from '@/lib/form-errors';
import { useFormatContext } from '@/lib/session';
import { usePermission } from '@/stores/session-store';
import {
  type ProductInput,
  useCreateCategory,
  useCreateProduct,
  useDeleteCategory,
  useProductCategories,
  useProducts,
  useUpdateCategory,
  useUpdateProduct,
} from '../api/use-inventory';
import { Pager, quantity } from './inventory-bits';
import { InventoryNav } from './inventory-nav';

/**
 * The product catalogue: retail products sold at the till, consumables used
 * by services, or both. Products are retired, never deleted (the stock
 * ledger and invoices keep them).
 */
export function ProductsPanel() {
  const ctx = useFormatContext();
  const canManage = usePermission('inventory.manage');
  const [search, setSearch] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<Product | 'new' | null>(null);
  const deferred = useDeferredValue(search.trim());
  const products = useProducts({
    page,
    pageSize: 25,
    search: deferred || undefined,
    categoryId: categoryId || undefined,
  });
  const categories = useProductCategories();

  const newButton = canManage && (
    <Button onClick={() => setEditing('new')}>
      <Plus aria-hidden />
      New product
    </Button>
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Inventory"
        description="Products sold at the till and used by services."
        actions={newButton}
      />
      <InventoryNav />

      <div className="flex flex-col gap-3 sm:flex-row">
        <Input
          type="search"
          placeholder="Search by name, code or barcode"
          aria-label="Search products"
          className="sm:max-w-xs"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
          }}
        />
        <NativeSelect
          aria-label="Category"
          className="sm:w-56"
          value={categoryId}
          onChange={(e) => {
            setCategoryId(e.target.value);
            setPage(1);
          }}
        >
          <option value="">All categories</option>
          {categories.data?.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </NativeSelect>
      </div>

      {products.isError ? (
        <QueryError error={products.error} onRetry={() => void products.refetch()} />
      ) : !products.data ? (
        <Skeleton className="h-64 w-full" />
      ) : products.data.items.length === 0 ? (
        <EmptyState
          icon={Package}
          title={deferred || categoryId ? 'No matching products' : 'No products yet'}
          description={
            deferred || categoryId
              ? 'Try another search or category.'
              : 'Add what you sell at the till and what your services use.'
          }
          action={!deferred && !categoryId ? newButton : undefined}
        />
      ) : (
        <>
          <Card className="py-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Product</TableHead>
                  <TableHead className="hidden md:table-cell">Use</TableHead>
                  <TableHead className="hidden text-right sm:table-cell">Price</TableHead>
                  <TableHead className="hidden text-right lg:table-cell">Cost</TableHead>
                  <TableHead className="text-right">On hand</TableHead>
                  {canManage && <TableHead className="w-0" />}
                </TableRow>
              </TableHeader>
              <TableBody>
                {products.data.items.map((p) => (
                  <TableRow key={p.id} className={p.isActive ? undefined : 'opacity-60'}>
                    <TableCell>
                      <span className="font-medium">{p.name}</span>
                      {!p.isActive && (
                        <Badge variant="muted" className="ml-2">
                          Retired
                        </Badge>
                      )}
                      <span className="block text-xs text-muted-foreground">
                        {[p.sku, p.categoryName, p.trackBatches ? 'Batches' : null]
                          .filter(Boolean)
                          .join(' · ')}
                      </span>
                    </TableCell>
                    <TableCell className="hidden md:table-cell">
                      <div className="flex flex-wrap gap-1">
                        {p.isRetail && <Badge variant="info">Retail</Badge>}
                        {p.isConsumable && <Badge variant="secondary">Services</Badge>}
                      </div>
                    </TableCell>
                    <TableCell className="hidden text-right tabular-nums sm:table-cell">
                      {p.retailPrice ? formatMoney(p.retailPrice, ctx) : '—'}
                    </TableCell>
                    <TableCell className="hidden text-right tabular-nums lg:table-cell">
                      {p.costPrice ? formatMoney(p.costPrice, ctx) : '—'}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {quantity(p.onHand, p.unit)}
                    </TableCell>
                    {canManage && (
                      <TableCell>
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label={`Edit ${p.name}`}
                          onClick={() => setEditing(p)}
                        >
                          <Pencil />
                        </Button>
                      </TableCell>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>
          <Pager meta={products.data.meta} page={page} onPage={setPage} />
        </>
      )}

      <CategoriesCard
        categories={categories.data}
        error={categories.isError ? categories.error : null}
        canManage={canManage}
      />

      {editing && (
        <ProductDialog
          product={editing === 'new' ? null : editing}
          categories={categories.data ?? []}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}

function CategoriesCard({
  categories,
  error,
  canManage,
}: {
  categories: ProductCategory[] | undefined;
  error: unknown;
  canManage: boolean;
}) {
  const create = useCreateCategory();
  const update = useUpdateCategory();
  const remove = useDeleteCategory();
  const [name, setName] = useState('');
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const [deleting, setDeleting] = useState<ProductCategory | null>(null);

  const add = () =>
    create.mutate(
      { name: name.trim() },
      {
        onSuccess: () => setName(''),
        onError: (e) => toast.error(errorMessage(e)),
      },
    );

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Tags className="size-4" aria-hidden />
          Categories
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {error ? (
          <QueryError error={error} />
        ) : !categories ? (
          <Skeleton className="h-16 w-full" />
        ) : categories.length === 0 ? (
          <p className="text-sm text-muted-foreground">No categories yet.</p>
        ) : (
          <ul className="divide-y">
            {categories.map((c) => (
              <li key={c.id} className="flex items-center justify-between gap-2 py-2 text-sm">
                {renaming?.id === c.id ? (
                  <form
                    className="flex flex-1 gap-2"
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (!renaming.name.trim()) return;
                      update.mutate(
                        { id: c.id, name: renaming.name.trim() },
                        {
                          onSuccess: () => setRenaming(null),
                          onError: (err) => toast.error(errorMessage(err)),
                        },
                      );
                    }}
                  >
                    <Input
                      autoFocus
                      aria-label="Category name"
                      maxLength={100}
                      value={renaming.name}
                      onChange={(e) => setRenaming({ id: c.id, name: e.target.value })}
                    />
                    <Button type="submit" size="sm" disabled={update.isPending}>
                      Save
                    </Button>
                  </form>
                ) : (
                  <>
                    <span>
                      {c.name}{' '}
                      <span className="text-muted-foreground">
                        ({c.productCount} {c.productCount === 1 ? 'product' : 'products'})
                      </span>
                    </span>
                    {canManage && (
                      <span className="flex gap-1">
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label={`Rename ${c.name}`}
                          onClick={() => setRenaming({ id: c.id, name: c.name })}
                        >
                          <Pencil />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label={`Delete ${c.name}`}
                          disabled={c.productCount > 0}
                          onClick={() => setDeleting(c)}
                        >
                          <Trash2 />
                        </Button>
                      </span>
                    )}
                  </>
                )}
              </li>
            ))}
          </ul>
        )}
        {canManage && (
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (name.trim()) add();
            }}
          >
            <Input
              aria-label="New category"
              placeholder="New category"
              maxLength={100}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
            <Button type="submit" variant="outline" disabled={!name.trim() || create.isPending}>
              Add
            </Button>
          </form>
        )}
      </CardContent>
      <ConfirmDialog
        open={Boolean(deleting)}
        onOpenChange={(open) => !open && setDeleting(null)}
        title="Delete category?"
        description={`"${deleting?.name}" has no products and will be removed.`}
        confirmLabel="Delete"
        destructive
        onConfirm={() =>
          deleting &&
          remove.mutate(deleting.id, {
            onSuccess: () => setDeleting(null),
            onError: (e) => toast.error(errorMessage(e)),
          })
        }
      />
    </Card>
  );
}

function ProductDialog({
  product,
  categories,
  onClose,
}: {
  product: Product | null;
  categories: ProductCategory[];
  onClose: () => void;
}) {
  const create = useCreateProduct();
  const update = useUpdateProduct();
  const pending = create.isPending || update.isPending;

  const [name, setName] = useState(product?.name ?? '');
  const [categoryId, setCategoryId] = useState(product?.categoryId ?? '');
  const [sku, setSku] = useState(product?.sku ?? '');
  const [barcode, setBarcode] = useState(product?.barcode ?? '');
  const [unit, setUnit] = useState(product?.unit ?? 'pcs');
  const [isRetail, setRetail] = useState(product?.isRetail ?? true);
  const [isConsumable, setConsumable] = useState(product?.isConsumable ?? false);
  const [retailPrice, setRetailPrice] = useState(product?.retailPrice ?? '');
  const [costPrice, setCostPrice] = useState(product?.costPrice ?? '');
  const [reorderLevel, setReorderLevel] = useState(product?.reorderLevel ?? '');
  const [trackBatches, setTrackBatches] = useState(product?.trackBatches ?? false);
  const [isActive, setActive] = useState(product?.isActive ?? true);
  const [failure, setFailure] = useState<string | null>(null);

  const valid =
    name.trim().length > 0 &&
    unit.trim().length > 0 &&
    (isRetail || isConsumable) &&
    (!isRetail || isMoney(retailPrice)) &&
    (retailPrice === '' || isMoney(retailPrice)) &&
    (costPrice === '' || isMoney(costPrice)) &&
    (reorderLevel === '' || isNonNegativeQuantity(reorderLevel.trim()));

  const submit = () => {
    const input: ProductInput = {
      name: name.trim(),
      categoryId: categoryId || null,
      sku: sku.trim() || null,
      barcode: barcode.trim() || null,
      unit: unit.trim(),
      isRetail,
      isConsumable,
      retailPrice: retailPrice || null,
      costPrice: costPrice || null,
      reorderLevel: reorderLevel.trim() || null,
      trackBatches,
      isActive,
    };
    const options = {
      onSuccess: () => {
        toast.success(product ? 'Product updated' : 'Product added');
        onClose();
      },
      onError: (error: unknown) => setFailure(errorMessage(error)),
    };
    if (product) update.mutate({ id: product.id, ...input }, options);
    else create.mutate(input, options);
  };

  return (
    <Dialog open onOpenChange={(open) => !open && !pending && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{product ? 'Edit product' : 'New product'}</DialogTitle>
          <DialogDescription>
            Price and cost changes apply from now on; past sales and stock keep theirs.
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (valid) submit();
          }}
        >
          <FormField id="product-name" label="Name">
            <Input
              autoFocus
              maxLength={150}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </FormField>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField id="product-category" label="Category">
              <NativeSelect value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
                <option value="">None</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </NativeSelect>
            </FormField>
            <FormField id="product-unit" label="Unit" hint="What one unit of stock is.">
              <Input
                list="product-units"
                maxLength={16}
                value={unit}
                onChange={(e) => setUnit(e.target.value)}
              />
            </FormField>
            <datalist id="product-units">
              {SUGGESTED_PRODUCT_UNITS.map((u) => (
                <option key={u} value={u} />
              ))}
            </datalist>
            <FormField id="product-sku" label="Code (SKU, optional)">
              <Input maxLength={64} value={sku} onChange={(e) => setSku(e.target.value)} />
            </FormField>
            <FormField id="product-barcode" label="Barcode (optional)">
              <Input maxLength={64} value={barcode} onChange={(e) => setBarcode(e.target.value)} />
            </FormField>
          </div>

          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">Used for</legend>
            <div className="flex items-center gap-2">
              <Checkbox
                id="product-retail"
                checked={isRetail}
                onCheckedChange={(c) => setRetail(c === true)}
              />
              <Label htmlFor="product-retail">Sold at the till</Label>
            </div>
            <div className="flex items-center gap-2">
              <Checkbox
                id="product-consumable"
                checked={isConsumable}
                onCheckedChange={(c) => setConsumable(c === true)}
              />
              <Label htmlFor="product-consumable">Used up by services (recipes)</Label>
            </div>
            {!isRetail && !isConsumable && (
              <p className="text-sm text-destructive">Choose at least one.</p>
            )}
          </fieldset>

          <div className="grid gap-4 sm:grid-cols-3">
            <FormField id="product-price" label={isRetail ? 'Till price' : 'Till price (optional)'}>
              <Input
                inputMode="decimal"
                value={retailPrice}
                onChange={(e) => setRetailPrice(e.target.value.trim())}
              />
            </FormField>
            <FormField id="product-cost" label="Cost (optional)" hint="Updated by each receipt.">
              <Input
                inputMode="decimal"
                value={costPrice}
                onChange={(e) => setCostPrice(e.target.value.trim())}
              />
            </FormField>
            <FormField id="product-reorder" label="Reorder level" hint="Empty: no alert.">
              <Input
                inputMode="decimal"
                value={reorderLevel}
                onChange={(e) => setReorderLevel(e.target.value)}
              />
            </FormField>
          </div>

          <div className="flex items-center gap-2">
            <Checkbox
              id="product-batches"
              checked={trackBatches}
              onCheckedChange={(c) => setTrackBatches(c === true)}
            />
            <Label htmlFor="product-batches">
              Record batches and expiry dates (first expiry is used first)
            </Label>
          </div>
          {product && (
            <div className="flex items-center gap-2">
              <Checkbox
                id="product-active"
                checked={isActive}
                onCheckedChange={(c) => setActive(c === true)}
              />
              <Label htmlFor="product-active">
                Active (retired products cannot be sold or ordered)
              </Label>
            </div>
          )}

          {failure && <FormAlert>{failure}</FormAlert>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={!valid || pending}>
              {pending && <Loader2 className="animate-spin" aria-hidden />}
              {product ? 'Save product' : 'Add product'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
