'use client';

import {
  type BranchOption,
  type CustomerSegment,
  describeSegmentRules,
  GENDERS,
  MESSAGE_CHANNEL_LABELS,
  MESSAGE_CHANNELS,
  type MessageChannel,
  type SegmentPreview,
  type SegmentRules,
  validateSegmentRules,
} from '@salon/shared';
import { Archive, ArchiveRestore, Loader2, Pencil, Plus, UsersRound } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { EmptyState } from '@/components/shared/empty-state';
import { FormAlert } from '@/components/shared/form-alert';
import { FormField } from '@/components/shared/form-field';
import { QueryError } from '@/components/shared/query-error';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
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
import { errorMessage } from '@/lib/form-errors';
import { useSessionStore } from '@/stores/session-store';
import {
  useCreateSegment,
  usePreviewSegment,
  useSegments,
  useUpdateSegment,
} from '../api/use-marketing';

const EMPTY_BRANCHES: readonly BranchOption[] = [];
const MONTHS = Array.from({ length: 12 }, (_, i) =>
  new Date(Date.UTC(2000, i, 1)).toLocaleString('en', { month: 'long', timeZone: 'UTC' }),
);
const GENDER_LABEL = { FEMALE: 'Women', MALE: 'Men', OTHER: 'Other' } as const;

/** The branch names of the session, for describing rules. */
export function useBranchNames(): ReadonlyMap<string, string> {
  const branches = useSessionStore((s) => s.me?.branches ?? EMPTY_BRANCHES);
  return useMemo(() => new Map(branches.map((b) => [b.id, b.name])), [branches]);
}

/** Segments: saved groups of clients, counted again each time they are used. */
export function SegmentsPanel({ canManage }: { canManage: boolean }) {
  const [showArchived, setShowArchived] = useState(false);
  const [editing, setEditing] = useState<CustomerSegment | 'new' | null>(null);
  const segments = useSegments({ includeArchived: showArchived });
  const update = useUpdateSegment();
  const names = useBranchNames();

  const newButton = canManage && (
    <Button onClick={() => setEditing('new')}>
      <Plus aria-hidden />
      New segment
    </Button>
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Checkbox
            id="segments-archived"
            checked={showArchived}
            onCheckedChange={(v) => setShowArchived(v === true)}
          />
          <Label htmlFor="segments-archived" className="font-normal">
            Show archived
          </Label>
        </div>
        {newButton}
      </div>
      {segments.isError ? (
        <QueryError error={segments.error} onRetry={() => void segments.refetch()} />
      ) : !segments.data ? (
        <Skeleton className="h-48 w-full" />
      ) : segments.data.items.length === 0 ? (
        <EmptyState
          icon={UsersRound}
          title="No segments yet"
          description="A segment is a group of clients, such as “not seen for 60 days” or “birthdays this month”."
          action={newButton || undefined}
        />
      ) : (
        <Card className="py-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Segment</TableHead>
                <TableHead className="hidden md:table-cell">Who</TableHead>
                <TableHead className="w-0" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {segments.data.items.map((s) => (
                <TableRow key={s.id} className={s.isArchived ? 'opacity-60' : undefined}>
                  <TableCell>
                    <span className="font-medium">{s.name}</span>
                    {s.isArchived && (
                      <Badge variant="muted" className="ml-2">
                        Archived
                      </Badge>
                    )}
                    {s.description && (
                      <span className="block text-xs text-muted-foreground">{s.description}</span>
                    )}
                  </TableCell>
                  <TableCell className="hidden text-sm text-muted-foreground md:table-cell">
                    {describeSegmentRules(s.rules, names).join(' · ')}
                  </TableCell>
                  <TableCell>
                    {canManage && (
                      <div className="flex gap-1">
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label={`Edit ${s.name}`}
                          onClick={() => setEditing(s)}
                        >
                          <Pencil />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label={s.isArchived ? `Restore ${s.name}` : `Archive ${s.name}`}
                          disabled={update.isPending}
                          onClick={() =>
                            update.mutate(
                              { id: s.id, archived: !s.isArchived },
                              {
                                onSuccess: () =>
                                  toast.success(
                                    s.isArchived ? 'Segment restored' : 'Segment archived',
                                  ),
                                onError: (error) => toast.error(errorMessage(error)),
                              },
                            )
                          }
                        >
                          {s.isArchived ? <ArchiveRestore /> : <Archive />}
                        </Button>
                      </div>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}
      {editing && (
        <SegmentDialog
          key={editing === 'new' ? 'new' : editing.id}
          segment={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}

type Membership = '' | 'yes' | 'no';

interface RuleForm {
  branchIds: string[];
  lastVisitOlderThanDays: string;
  lastVisitWithinDays: string;
  neverVisited: boolean;
  minVisits: string;
  minSpend: string;
  genders: (typeof GENDERS)[number][];
  birthdayMonth: string;
  createdWithinDays: string;
  membership: Membership;
}

const toForm = (rules: SegmentRules): RuleForm => ({
  branchIds: rules.branchIds ?? [],
  lastVisitOlderThanDays: rules.lastVisitOlderThanDays?.toString() ?? '',
  lastVisitWithinDays: rules.lastVisitWithinDays?.toString() ?? '',
  neverVisited: rules.neverVisited ?? false,
  minVisits: rules.minVisits?.toString() ?? '',
  minSpend: rules.minSpend ?? '',
  genders: rules.genders ?? [],
  birthdayMonth: rules.birthdayMonth?.toString() ?? '',
  createdWithinDays: rules.createdWithinDays?.toString() ?? '',
  membership:
    rules.hasActiveMembership === undefined ? '' : rules.hasActiveMembership ? 'yes' : 'no',
});

/** The form as rules (empty fields dropped; numbers parsed). Exported for tests. */
export function toRules(form: RuleForm): SegmentRules {
  const int = (v: string) => (v.trim() && /^\d+$/.test(v.trim()) ? Number(v.trim()) : undefined);
  const rules: SegmentRules = {};
  if (form.branchIds.length) rules.branchIds = form.branchIds;
  const older = int(form.lastVisitOlderThanDays);
  if (older !== undefined) rules.lastVisitOlderThanDays = older;
  const within = int(form.lastVisitWithinDays);
  if (within !== undefined) rules.lastVisitWithinDays = within;
  if (form.neverVisited) rules.neverVisited = true;
  const visits = int(form.minVisits);
  if (visits !== undefined) rules.minVisits = visits;
  if (form.minSpend.trim()) rules.minSpend = form.minSpend.trim();
  if (form.genders.length) rules.genders = form.genders;
  const month = int(form.birthdayMonth);
  if (month !== undefined) rules.birthdayMonth = month;
  const created = int(form.createdWithinDays);
  if (created !== undefined) rules.createdWithinDays = created;
  if (form.membership) rules.hasActiveMembership = form.membership === 'yes';
  return rules;
}

function SegmentDialog({
  segment,
  onClose,
}: {
  segment: CustomerSegment | null;
  onClose: () => void;
}) {
  const branches = useSessionStore((s) => s.me?.branches ?? EMPTY_BRANCHES);
  const create = useCreateSegment();
  const update = useUpdateSegment();
  const preview = usePreviewSegment();
  const [name, setName] = useState(segment?.name ?? '');
  const [description, setDescription] = useState(segment?.description ?? '');
  const [form, setForm] = useState<RuleForm>(toForm(segment?.rules ?? {}));
  const [channel, setChannel] = useState<MessageChannel>('SMS');
  const [counts, setCounts] = useState<SegmentPreview | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const rules = toRules(form);
  const errors = validateSegmentRules(rules);
  const valid = name.trim() && Object.keys(errors).length === 0;
  const pending = create.isPending || update.isPending;
  const rulesKey = JSON.stringify(rules);
  const previewMutate = preview.mutate;

  // Count who matches as the rules change (debounced).
  useEffect(() => {
    if (Object.keys(validateSegmentRules(JSON.parse(rulesKey) as SegmentRules)).length) return;
    const timer = setTimeout(
      () =>
        previewMutate(
          { rules: JSON.parse(rulesKey) as SegmentRules, channel },
          { onSuccess: setCounts, onError: () => setCounts(null) },
        ),
      400,
    );
    return () => clearTimeout(timer);
  }, [rulesKey, channel, previewMutate]);

  const set = <K extends keyof RuleForm>(key: K, value: RuleForm[K]) =>
    setForm({ ...form, [key]: value });
  const toggle = <T,>(list: T[], value: T, on: boolean) =>
    on ? [...list, value] : list.filter((v) => v !== value);

  const submit = () => {
    setFailure(null);
    const input = { name: name.trim(), description: description.trim() || null, rules };
    const options = {
      onSuccess: () => {
        toast.success(segment ? 'Segment saved' : 'Segment created');
        onClose();
      },
      onError: (error: Error) => setFailure(errorMessage(error)),
    };
    if (segment) update.mutate({ id: segment.id, ...input }, options);
    else create.mutate(input, options);
  };

  return (
    <Dialog open onOpenChange={(open) => !open && !pending && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{segment ? 'Edit segment' : 'New segment'}</DialogTitle>
          <DialogDescription>
            Clients matching every condition you set. Leave a condition empty to ignore it.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField id="segment-name" label="Name">
            <Input value={name} maxLength={100} onChange={(e) => setName(e.target.value)} />
          </FormField>
          <FormField id="segment-description" label="Description (optional)">
            <Input
              value={description}
              maxLength={255}
              onChange={(e) => setDescription(e.target.value)}
            />
          </FormField>
        </div>

        <fieldset className="grid gap-4 rounded-md border p-4 sm:grid-cols-2">
          <legend className="px-1 text-sm font-medium">Visits</legend>
          <FormField
            id="rule-older"
            label="Last visit at least … days ago"
            error={errors.lastVisitOlderThanDays}
          >
            <Input
              inputMode="numeric"
              value={form.lastVisitOlderThanDays}
              disabled={form.neverVisited}
              onChange={(e) => set('lastVisitOlderThanDays', e.target.value)}
            />
          </FormField>
          <FormField
            id="rule-within"
            label="Visited in the last … days"
            error={errors.lastVisitWithinDays}
          >
            <Input
              inputMode="numeric"
              value={form.lastVisitWithinDays}
              disabled={form.neverVisited}
              onChange={(e) => set('lastVisitWithinDays', e.target.value)}
            />
          </FormField>
          <FormField id="rule-visits" label="At least … visits" error={errors.minVisits}>
            <Input
              inputMode="numeric"
              value={form.minVisits}
              disabled={form.neverVisited}
              onChange={(e) => set('minVisits', e.target.value)}
            />
          </FormField>
          <FormField id="rule-spend" label="Spent at least" error={errors.minSpend}>
            <Input
              inputMode="decimal"
              value={form.minSpend}
              onChange={(e) => set('minSpend', e.target.value)}
            />
          </FormField>
          <div className="flex items-center gap-2 sm:col-span-2">
            <Checkbox
              id="rule-never"
              checked={form.neverVisited}
              onCheckedChange={(v) => set('neverVisited', v === true)}
            />
            <Label htmlFor="rule-never" className="font-normal">
              Never visited (booked or added, but no completed visit)
            </Label>
          </div>
          {errors.neverVisited && (
            <p className="text-sm text-destructive sm:col-span-2">{errors.neverVisited}</p>
          )}
          {branches.length > 1 && (
            <div className="space-y-2 sm:col-span-2">
              <p className="text-sm">At these branches (all when none is ticked)</p>
              <div className="flex flex-wrap gap-4">
                {branches.map((b) => (
                  <div key={b.id} className="flex items-center gap-2">
                    <Checkbox
                      id={`rule-branch-${b.id}`}
                      checked={form.branchIds.includes(b.id)}
                      onCheckedChange={(v) =>
                        set('branchIds', toggle(form.branchIds, b.id, v === true))
                      }
                    />
                    <Label htmlFor={`rule-branch-${b.id}`} className="font-normal">
                      {b.name}
                    </Label>
                  </div>
                ))}
              </div>
            </div>
          )}
        </fieldset>

        <fieldset className="grid gap-4 rounded-md border p-4 sm:grid-cols-3">
          <legend className="px-1 text-sm font-medium">Profile</legend>
          <FormField id="rule-birthday" label="Birthday in" error={errors.birthdayMonth}>
            <NativeSelect
              value={form.birthdayMonth}
              onChange={(e) => set('birthdayMonth', e.target.value)}
            >
              <option value="">Any month</option>
              {MONTHS.map((m, i) => (
                <option key={m} value={i + 1}>
                  {m}
                </option>
              ))}
            </NativeSelect>
          </FormField>
          <FormField
            id="rule-created"
            label="New in the last … days"
            error={errors.createdWithinDays}
          >
            <Input
              inputMode="numeric"
              value={form.createdWithinDays}
              onChange={(e) => set('createdWithinDays', e.target.value)}
            />
          </FormField>
          <FormField id="rule-membership" label="Membership">
            <NativeSelect
              value={form.membership}
              onChange={(e) => set('membership', e.target.value as Membership)}
            >
              <option value="">Anyone</option>
              <option value="yes">Active members</option>
              <option value="no">Not members</option>
            </NativeSelect>
          </FormField>
          <div className="flex flex-wrap gap-4 sm:col-span-3">
            {GENDERS.map((g) => (
              <div key={g} className="flex items-center gap-2">
                <Checkbox
                  id={`rule-gender-${g}`}
                  checked={form.genders.includes(g)}
                  onCheckedChange={(v) => set('genders', toggle(form.genders, g, v === true))}
                />
                <Label htmlFor={`rule-gender-${g}`} className="font-normal">
                  {GENDER_LABEL[g]}
                </Label>
              </div>
            ))}
          </div>
        </fieldset>

        <div className="flex flex-wrap items-center gap-3 rounded-md bg-muted p-3 text-sm">
          {counts ? (
            <>
              <span>
                <strong className="tabular-nums">{counts.matching}</strong> clients match
              </span>
              <span>·</span>
              <span>
                <strong className="tabular-nums">{counts.reachable}</strong> can get{' '}
              </span>
            </>
          ) : (
            <span className="text-muted-foreground">Counting…</span>
          )}
          <NativeSelect
            aria-label="Channel to count"
            className="h-8 w-32"
            value={channel}
            onChange={(e) => setChannel(e.target.value as MessageChannel)}
          >
            {MESSAGE_CHANNELS.map((c) => (
              <option key={c} value={c}>
                {MESSAGE_CHANNEL_LABELS[c]}
              </option>
            ))}
          </NativeSelect>
          <span className="text-muted-foreground">
            (agreed to marketing, with a number or email)
          </span>
        </div>

        {failure && <FormAlert>{failure}</FormAlert>}
        <DialogFooter>
          <Button variant="outline" disabled={pending} onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={!valid || pending} onClick={submit}>
            {pending && <Loader2 className="animate-spin" aria-hidden />}
            {segment ? 'Save' : 'Create segment'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
