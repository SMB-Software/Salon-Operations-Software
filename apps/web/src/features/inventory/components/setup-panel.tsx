'use client';

import type { ServiceRecipe } from '@salon/shared';
import { FlaskConical, Loader2, Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { EmptyState } from '@/components/shared/empty-state';
import { FormAlert } from '@/components/shared/form-alert';
import { FormField } from '@/components/shared/form-field';
import { PageHeader } from '@/components/shared/page-header';
import { QueryError } from '@/components/shared/query-error';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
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
import { useServices } from '@/features/services/api/use-services';
import { errorMessage } from '@/lib/form-errors';
import { usePermission } from '@/stores/session-store';
import {
  useInventorySettings,
  useRecipes,
  useSetRecipe,
  useUpdateInventorySettings,
} from '../api/use-inventory';
import { quantity, useProductOptions, validQuantity } from './inventory-bits';
import { InventoryNav } from './inventory-nav';

/** What services use from stock, and whether stock may go below zero. */
export function SetupPanel() {
  const canManage = usePermission('inventory.manage');
  const recipes = useRecipes();
  const [editing, setEditing] = useState<{
    serviceId: string;
    recipe: ServiceRecipe | null;
  } | null>(null);

  return (
    <div className="space-y-6">
      <PageHeader title="Inventory" description="Service recipes and the stock policy." />
      <InventoryNav />
      <PolicyCard canManage={canManage} />

      <Card>
        <CardHeader className="flex flex-row items-start justify-between gap-4">
          <div className="space-y-1.5">
            <CardTitle className="text-base">Service recipes</CardTitle>
            <CardDescription>
              Products a service uses each time it is done, taken from stock when it is sold.
            </CardDescription>
          </div>
          {canManage && (
            <Button size="sm" onClick={() => setEditing({ serviceId: '', recipe: null })}>
              <Plus aria-hidden />
              Add recipe
            </Button>
          )}
        </CardHeader>
        <CardContent>
          {recipes.isError ? (
            <QueryError error={recipes.error} onRetry={() => void recipes.refetch()} />
          ) : !recipes.data ? (
            <Skeleton className="h-24 w-full" />
          ) : recipes.data.length === 0 ? (
            <EmptyState
              icon={FlaskConical}
              title="No recipes yet"
              description="For example, a hair colour service using 60 ml of colour cream."
            />
          ) : (
            <ul className="divide-y text-sm">
              {recipes.data.map((r) => (
                <li key={r.serviceId} className="flex items-start justify-between gap-2 py-2">
                  <span>
                    <span className="font-medium">{r.serviceName}</span>
                    <span className="block text-muted-foreground">
                      {r.items
                        .map((i) => `${quantity(i.quantity, i.unit)} ${i.productName}`)
                        .join(', ')}
                    </span>
                  </span>
                  {canManage && (
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Edit the recipe of ${r.serviceName}`}
                      onClick={() => setEditing({ serviceId: r.serviceId, recipe: r })}
                    >
                      <Pencil />
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      {editing && (
        <RecipeDialog
          serviceId={editing.serviceId}
          recipe={editing.recipe}
          existing={recipes.data?.map((r) => r.serviceId) ?? []}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}

function PolicyCard({ canManage }: { canManage: boolean }) {
  const settings = useInventorySettings();
  const update = useUpdateInventorySettings();
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Negative stock</CardTitle>
        <CardDescription>
          Services always use what their recipes need, even when the count says there is none left.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {settings.isError ? (
          <QueryError error={settings.error} onRetry={() => void settings.refetch()} />
        ) : !settings.data ? (
          <Skeleton className="h-6 w-64" />
        ) : (
          <div className="flex items-center gap-2">
            <Checkbox
              id="allow-negative"
              disabled={!canManage || update.isPending}
              checked={settings.data.allowNegativeStock}
              onCheckedChange={(checked) =>
                update.mutate(
                  { allowNegativeStock: checked === true },
                  {
                    onSuccess: () => toast.success('Stock policy saved'),
                    onError: (error) => toast.error(errorMessage(error)),
                  },
                )
              }
            />
            <Label htmlFor="allow-negative">
              Let sales, adjustments and transfers take a branch below zero
            </Label>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

interface RecipeRow {
  productId: string;
  quantity: string;
}

function RecipeDialog({
  serviceId: initialServiceId,
  recipe,
  existing,
  onClose,
}: {
  serviceId: string;
  recipe: ServiceRecipe | null;
  existing: string[];
  onClose: () => void;
}) {
  const services = useServices({ status: 'active' });
  const products = useProductOptions('consumable');
  const save = useSetRecipe();
  const [serviceId, setServiceId] = useState(initialServiceId);
  const [rows, setRows] = useState<RecipeRow[]>(
    recipe?.items.map((i) => ({ productId: i.productId, quantity: i.quantity })) ?? [
      { productId: '', quantity: '' },
    ],
  );
  const [failure, setFailure] = useState<string | null>(null);

  const ids = rows.map((r) => r.productId);
  const duplicate = ids.some((id, i) => id && ids.indexOf(id) !== i);
  const valid =
    Boolean(serviceId) && !duplicate && rows.every((r) => r.productId && validQuantity(r.quantity));
  const setRow = (index: number, patch: Partial<RecipeRow>) =>
    setRows(rows.map((r, i) => (i === index ? { ...r, ...patch } : r)));

  const submit = (items: RecipeRow[]) =>
    save.mutate(
      {
        serviceId,
        items: items.map((r) => ({ productId: r.productId, quantity: r.quantity.trim() })),
      },
      {
        onSuccess: () => {
          toast.success(items.length ? 'Recipe saved' : 'Recipe removed');
          onClose();
        },
        onError: (error) => setFailure(errorMessage(error)),
      },
    );

  return (
    <Dialog open onOpenChange={(open) => !open && !save.isPending && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{recipe ? `Recipe: ${recipe.serviceName}` : 'New recipe'}</DialogTitle>
          <DialogDescription>
            Applies to services sold from now on. Only products marked as used in services can be
            chosen.
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (valid) submit(rows);
          }}
        >
          {!recipe && (
            <FormField id="recipe-service" label="Service">
              <NativeSelect value={serviceId} onChange={(e) => setServiceId(e.target.value)}>
                <option value="">Choose a service</option>
                {services.data?.items
                  .filter((s) => !existing.includes(s.id))
                  .map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
              </NativeSelect>
            </FormField>
          )}
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">Uses each time</legend>
            {products.data?.items.length === 0 && (
              <FormAlert>Mark a product as used by services under Products first.</FormAlert>
            )}
            {rows.map((row, i) => {
              const product = products.data?.items.find((p) => p.id === row.productId);
              return (
                <div key={i} className="grid grid-cols-[1fr_6rem_auto] items-end gap-2">
                  <FormField id={`recipe-product-${i}`} label="Product">
                    <NativeSelect
                      value={row.productId}
                      onChange={(e) => setRow(i, { productId: e.target.value })}
                    >
                      <option value="">Choose</option>
                      {products.data?.items.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </NativeSelect>
                  </FormField>
                  <FormField id={`recipe-quantity-${i}`} label={product?.unit ?? 'Qty'}>
                    <Input
                      inputMode="decimal"
                      value={row.quantity}
                      onChange={(e) => setRow(i, { quantity: e.target.value })}
                    />
                  </FormField>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label="Remove product"
                    disabled={rows.length === 1}
                    onClick={() => setRows(rows.filter((_, j) => j !== i))}
                  >
                    <Trash2 />
                  </Button>
                </div>
              );
            })}
            {duplicate && <p className="text-sm text-destructive">List each product once.</p>}
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setRows([...rows, { productId: '', quantity: '' }])}
            >
              <Plus aria-hidden />
              Add a product
            </Button>
          </fieldset>
          {failure && <FormAlert>{failure}</FormAlert>}
          <DialogFooter className="gap-2">
            {recipe && (
              <Button
                type="button"
                variant="outline"
                className="sm:mr-auto"
                disabled={save.isPending}
                onClick={() => submit([])}
              >
                Remove recipe
              </Button>
            )}
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={!valid || save.isPending}>
              {save.isPending && <Loader2 className="animate-spin" aria-hidden />}
              Save recipe
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
