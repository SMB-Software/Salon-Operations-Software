'use client';

import {
  type CommissionCalcType,
  type CommissionItemType,
  type CommissionRule,
  isMoney,
  isRate,
} from '@salon/shared';
import { ListChecks, Loader2, Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { EmptyState } from '@/components/shared/empty-state';
import { FormAlert } from '@/components/shared/form-alert';
import { FormField } from '@/components/shared/form-field';
import { PageHeader } from '@/components/shared/page-header';
import { QueryError } from '@/components/shared/query-error';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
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
import { useEmployees } from '@/features/employees/api/use-employees';
import { useServiceCategories, useServices } from '@/features/services/api/use-services';
import { formatMoney } from '@/lib/format';
import { errorMessage } from '@/lib/form-errors';
import { useFormatContext } from '@/lib/session';
import { usePermission } from '@/stores/session-store';
import {
  type CommissionRuleInput,
  useCommissionRules,
  useCreateCommissionRule,
  useUpdateCommissionRule,
} from '../api/use-commissions';
import { ruleRate, ruleTarget } from '../lib/labels';
import { CommissionsNav } from './commissions-nav';

/**
 * Commission rules. The most specific active rule decides a line's
 * commission: a person's own rule beats everyone's, a service beats its
 * category, a category beats "all services". Changes apply to sales from
 * now on; commissions already earned keep the rule they were earned with.
 */
export function CommissionRulesPanel() {
  const ctx = useFormatContext();
  const canManage = usePermission('commissions.manage');
  const rules = useCommissionRules();
  const update = useUpdateCommissionRule();
  const [editing, setEditing] = useState<CommissionRule | 'new' | null>(null);
  const fmt = (amount: string) => formatMoney(amount, ctx);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Commission rules"
        description="The most specific rule wins: a person's own rule, then a service, then its category, then all services."
        actions={
          canManage && (
            <Button onClick={() => setEditing('new')}>
              <Plus aria-hidden />
              New rule
            </Button>
          )
        }
      />
      <CommissionsNav />
      <p className="text-sm text-muted-foreground">
        Changing a rule affects sales from now on. Commissions already earned keep the rate they
        were earned with.
      </p>

      {rules.isError ? (
        <QueryError error={rules.error} onRetry={() => void rules.refetch()} />
      ) : !rules.data ? (
        <Skeleton className="h-64 w-full" />
      ) : rules.data.length === 0 ? (
        <EmptyState
          icon={ListChecks}
          title="No commission rules yet"
          description="Without a rule, sales earn no commission. Start with one for all services."
          action={
            canManage && (
              <Button onClick={() => setEditing('new')}>
                <Plus aria-hidden />
                New rule
              </Button>
            )
          }
        />
      ) : (
        <Card className="py-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Rule</TableHead>
                <TableHead className="hidden sm:table-cell">Applies to</TableHead>
                <TableHead>Commission</TableHead>
                {canManage && <TableHead className="w-0" />}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rules.data.map((rule) => (
                <TableRow key={rule.id} className={rule.isActive ? undefined : 'opacity-60'}>
                  <TableCell>
                    <span className="font-medium">{rule.name}</span>
                    {!rule.isActive && (
                      <Badge variant="muted" className="ml-2">
                        Off
                      </Badge>
                    )}
                    <span className="block text-xs text-muted-foreground sm:hidden">
                      {ruleTarget(rule)}
                    </span>
                  </TableCell>
                  <TableCell className="hidden sm:table-cell">{ruleTarget(rule)}</TableCell>
                  <TableCell className="tabular-nums">{ruleRate(rule, fmt)}</TableCell>
                  {canManage && (
                    <TableCell>
                      <div className="flex justify-end gap-1">
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={update.isPending}
                          onClick={() =>
                            update.mutate(
                              { id: rule.id, isActive: !rule.isActive },
                              { onError: (error) => toast.error(errorMessage(error)) },
                            )
                          }
                        >
                          {rule.isActive ? 'Turn off' : 'Turn on'}
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label={`Edit ${rule.name}`}
                          onClick={() => setEditing(rule)}
                        >
                          <Pencil />
                        </Button>
                      </div>
                    </TableCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}

      {editing && (
        <RuleDialog rule={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />
      )}
    </div>
  );
}

type Target = 'ALL' | 'CATEGORY' | 'SERVICE';

function RuleDialog({ rule, onClose }: { rule: CommissionRule | null; onClose: () => void }) {
  const employees = useEmployees({ status: 'ACTIVE' });
  const services = useServices({ status: 'active' });
  const categories = useServiceCategories();
  const create = useCreateCommissionRule();
  const update = useUpdateCommissionRule();
  const pending = create.isPending || update.isPending;

  const [name, setName] = useState(rule?.name ?? '');
  const [itemType, setItemType] = useState<CommissionItemType>(rule?.itemType ?? 'SERVICE');
  const [target, setTarget] = useState<Target>(
    rule?.service ? 'SERVICE' : rule?.category ? 'CATEGORY' : 'ALL',
  );
  const [serviceId, setServiceId] = useState(rule?.service?.id ?? '');
  const [categoryId, setCategoryId] = useState(rule?.category?.id ?? '');
  const [employeeId, setEmployeeId] = useState(rule?.employee?.id ?? '');
  const [calcType, setCalcType] = useState<CommissionCalcType>(rule?.calcType ?? 'PERCENT');
  const [rate, setRate] = useState(rule?.rate ? String(Number(rule.rate)) : '');
  const [fixedAmount, setFixedAmount] = useState(rule?.fixedAmount ?? '');
  const [tiers, setTiers] = useState(
    (rule?.tiers ?? []).map((t) => ({ fromAmount: t.fromAmount, rate: String(Number(t.rate)) })),
  );
  const [failure, setFailure] = useState<string | null>(null);

  const service = itemType === 'SERVICE';
  const tiersValid = tiers.every((t) => isMoney(t.fromAmount) && isRate(t.rate));
  const valid =
    name.trim().length > 0 &&
    (!service || target === 'ALL' || (target === 'SERVICE' ? serviceId : categoryId)) &&
    (calcType === 'PERCENT' ? isRate(rate) && tiersValid : isMoney(fixedAmount));

  const submit = () => {
    const input: CommissionRuleInput = {
      name: name.trim(),
      itemType,
      employeeId: employeeId || null,
      serviceId: service && target === 'SERVICE' ? serviceId : null,
      categoryId: service && target === 'CATEGORY' ? categoryId : null,
      calcType,
      rate: calcType === 'PERCENT' ? rate : null,
      fixedAmount: calcType === 'FIXED' ? fixedAmount : null,
      tiers: calcType === 'PERCENT' ? tiers : [],
    };
    const options = {
      onSuccess: () => {
        toast.success(rule ? 'Rule updated' : 'Rule added');
        onClose();
      },
      onError: (error: unknown) => setFailure(errorMessage(error)),
    };
    if (rule) update.mutate({ id: rule.id, ...input }, options);
    else create.mutate(input, options);
  };

  return (
    <Dialog open onOpenChange={(open) => !open && !pending && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{rule ? 'Edit rule' : 'New commission rule'}</DialogTitle>
          <DialogDescription>
            Applies to sales paid from now on. Past commissions do not change.
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (valid) submit();
          }}
        >
          <FormField id="rule-name" label="Name">
            <Input
              autoFocus
              maxLength={100}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </FormField>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField id="rule-item-type" label="Sold item">
              <NativeSelect
                value={itemType}
                onChange={(e) => setItemType(e.target.value as CommissionItemType)}
              >
                <option value="SERVICE">Services</option>
                <option value="PRODUCT">Products</option>
                <option value="CUSTOM">Custom items</option>
              </NativeSelect>
            </FormField>
            {service && (
              <FormField id="rule-target" label="Which services">
                <NativeSelect value={target} onChange={(e) => setTarget(e.target.value as Target)}>
                  <option value="ALL">All services</option>
                  <option value="CATEGORY">A category</option>
                  <option value="SERVICE">One service</option>
                </NativeSelect>
              </FormField>
            )}
          </div>
          {service && target === 'CATEGORY' && (
            <FormField id="rule-category" label="Category">
              <NativeSelect value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
                <option value="">Choose a category</option>
                {categories.data?.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </NativeSelect>
            </FormField>
          )}
          {service && target === 'SERVICE' && (
            <FormField id="rule-service" label="Service">
              <NativeSelect value={serviceId} onChange={(e) => setServiceId(e.target.value)}>
                <option value="">Choose a service</option>
                {services.data?.items.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </NativeSelect>
            </FormField>
          )}
          <FormField
            id="rule-employee"
            label="Staff member"
            hint="Leave as everyone for a shared rule."
          >
            <NativeSelect value={employeeId} onChange={(e) => setEmployeeId(e.target.value)}>
              <option value="">Everyone</option>
              {employees.data?.items.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.fullName}
                </option>
              ))}
            </NativeSelect>
          </FormField>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField id="rule-calc" label="Commission">
              <NativeSelect
                value={calcType}
                onChange={(e) => setCalcType(e.target.value as CommissionCalcType)}
              >
                <option value="PERCENT">Percentage of the sale</option>
                <option value="FIXED">Fixed amount per item</option>
              </NativeSelect>
            </FormField>
            {calcType === 'PERCENT' ? (
              <FormField id="rule-rate" label="Rate %" hint="Of the line's net price">
                <Input
                  inputMode="decimal"
                  value={rate}
                  onChange={(e) => setRate(e.target.value.trim())}
                />
              </FormField>
            ) : (
              <FormField id="rule-fixed" label="Amount per item">
                <Input
                  inputMode="decimal"
                  value={fixedAmount}
                  onChange={(e) => setFixedAmount(e.target.value.trim())}
                />
              </FormField>
            )}
          </div>

          {calcType === 'PERCENT' && (
            <fieldset className="space-y-2">
              <legend className="text-sm font-medium">Tiers (optional)</legend>
              <p className="text-xs text-muted-foreground">
                Higher rates once the person&apos;s sales this month pass a threshold. Each rate
                applies only to the sales within its band.
              </p>
              {tiers.map((tier, i) => (
                <div key={i} className="grid grid-cols-[1fr_6rem_auto] items-end gap-2">
                  <FormField id={`tier-from-${i}`} label="From monthly sales">
                    <Input
                      inputMode="decimal"
                      value={tier.fromAmount}
                      onChange={(e) =>
                        setTiers(
                          tiers.map((t, j) =>
                            j === i ? { ...t, fromAmount: e.target.value.trim() } : t,
                          ),
                        )
                      }
                    />
                  </FormField>
                  <FormField id={`tier-rate-${i}`} label="Rate %">
                    <Input
                      inputMode="decimal"
                      value={tier.rate}
                      onChange={(e) =>
                        setTiers(
                          tiers.map((t, j) =>
                            j === i ? { ...t, rate: e.target.value.trim() } : t,
                          ),
                        )
                      }
                    />
                  </FormField>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label="Remove tier"
                    onClick={() => setTiers(tiers.filter((_, j) => j !== i))}
                  >
                    <Trash2 />
                  </Button>
                </div>
              ))}
              {tiers.length < 10 && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setTiers([...tiers, { fromAmount: '', rate: '' }])}
                >
                  <Plus aria-hidden />
                  Add tier
                </Button>
              )}
            </fieldset>
          )}

          {failure && <FormAlert>{failure}</FormAlert>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={!valid || pending}>
              {pending && <Loader2 className="animate-spin" aria-hidden />}
              {rule ? 'Save rule' : 'Add rule'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
