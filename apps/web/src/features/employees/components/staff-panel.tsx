'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import type { Employee, EmployeeStatus } from '@salon/shared';
import { Loader2, MoreHorizontal, Plus, Users } from 'lucide-react';
import { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import { ConfirmDialog } from '@/components/shared/confirm-dialog';
import { EmptyState } from '@/components/shared/empty-state';
import { FormAlert } from '@/components/shared/form-alert';
import { FormField } from '@/components/shared/form-field';
import { PageHeader } from '@/components/shared/page-header';
import { QueryError } from '@/components/shared/query-error';
import { StatusBadge } from '@/components/shared/status-badge';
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useServices } from '@/features/services/api/use-services';
import { useMembers } from '@/features/settings/api/use-settings';
import { applyServerErrors, errorMessage } from '@/lib/form-errors';
import { usePermission, useSessionStore } from '@/stores/session-store';
import {
  type EmployeeInput,
  useCreateEmployee,
  useDeleteEmployee,
  useEmployees,
  useUpdateEmployee,
} from '../api/use-employees';
import { AttendanceTab } from './attendance-tab';
import { LeaveDialog } from './leave-dialog';
import { RosterTab } from './roster-tab';
import { WeeklyHoursDialog } from './weekly-hours-dialog';

/** Staff: profiles, working hours, leave, the weekly roster and attendance. */
export function StaffPanel() {
  const canManage = usePermission('employees.manage');
  const canClock = usePermission('attendance.record');
  return (
    <div className="space-y-6">
      <PageHeader title="Staff" description="Who works where and when, and what they do." />
      <Tabs defaultValue="staff">
        <TabsList>
          <TabsTrigger value="staff">Staff</TabsTrigger>
          <TabsTrigger value="roster">Roster</TabsTrigger>
          {canClock && <TabsTrigger value="attendance">Attendance</TabsTrigger>}
        </TabsList>
        <TabsContent value="staff">
          <StaffList canManage={canManage} />
        </TabsContent>
        <TabsContent value="roster">
          <RosterTab />
        </TabsContent>
        {canClock && (
          <TabsContent value="attendance">
            <AttendanceTab />
          </TabsContent>
        )}
      </Tabs>
    </div>
  );
}

type Dialogs =
  | { kind: 'edit'; employee: Employee | null }
  | { kind: 'hours'; employee: Employee }
  | { kind: 'leave'; employee: Employee }
  | { kind: 'remove'; employee: Employee };

function StaffList({ canManage }: { canManage: boolean }) {
  const [status, setStatus] = useState<EmployeeStatus | ''>('ACTIVE');
  const employees = useEmployees({ status: status || undefined });
  const branches = useSessionStore((s) => s.me?.branches ?? []);
  const [dialog, setDialog] = useState<Dialogs | null>(null);
  const remove = useDeleteEmployee();
  const branchName = (id: string) => branches.find((b) => b.id === id)?.name ?? 'Another branch';

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <NativeSelect
          aria-label="Status"
          className="sm:w-44"
          value={status}
          onChange={(e) => setStatus(e.target.value as EmployeeStatus | '')}
        >
          <option value="ACTIVE">Active</option>
          <option value="INACTIVE">Inactive</option>
          <option value="">Everyone</option>
        </NativeSelect>
        {canManage && (
          <Button
            className="sm:ml-auto"
            onClick={() => setDialog({ kind: 'edit', employee: null })}
          >
            <Plus aria-hidden />
            Add staff member
          </Button>
        )}
      </div>

      {employees.isError ? (
        <QueryError error={employees.error} onRetry={() => void employees.refetch()} />
      ) : !employees.data ? (
        <Skeleton className="h-48 w-full" />
      ) : employees.data.items.length === 0 ? (
        <EmptyState
          icon={Users}
          title="No staff here yet"
          description="Add the people who take bookings. Linking a login is optional."
        />
      ) : (
        <Card className="py-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead className="hidden sm:table-cell">Branch</TableHead>
                <TableHead className="hidden md:table-cell">Services</TableHead>
                <TableHead>Status</TableHead>
                {canManage && (
                  <TableHead className="w-12">
                    <span className="sr-only">Actions</span>
                  </TableHead>
                )}
              </TableRow>
            </TableHeader>
            <TableBody>
              {employees.data.items.map((employee) => (
                <TableRow key={employee.id}>
                  <TableCell>
                    <span className="font-medium">{employee.fullName}</span>
                    {employee.jobTitle && (
                      <span className="block text-xs text-muted-foreground">
                        {employee.jobTitle}
                      </span>
                    )}
                  </TableCell>
                  <TableCell className="hidden text-muted-foreground sm:table-cell">
                    {branchName(employee.branchId)}
                  </TableCell>
                  <TableCell className="hidden text-muted-foreground md:table-cell">
                    {employee.serviceIds.length
                      ? `${employee.serviceIds.length} services`
                      : 'Any service'}
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-wrap gap-1">
                      <StatusBadge status={employee.status} />
                      {!employee.bookable && <Badge variant="muted">Not bookable</Badge>}
                    </div>
                  </TableCell>
                  {canManage && (
                    <TableCell>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            aria-label={`Actions for ${employee.fullName}`}
                          >
                            <MoreHorizontal />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem onSelect={() => setDialog({ kind: 'edit', employee })}>
                            Edit
                          </DropdownMenuItem>
                          <DropdownMenuItem onSelect={() => setDialog({ kind: 'hours', employee })}>
                            Working hours
                          </DropdownMenuItem>
                          <DropdownMenuItem onSelect={() => setDialog({ kind: 'leave', employee })}>
                            Leave
                          </DropdownMenuItem>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem
                            variant="destructive"
                            onSelect={() => setDialog({ kind: 'remove', employee })}
                          >
                            Remove
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </TableCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}

      <Dialog open={dialog?.kind === 'edit'} onOpenChange={(open) => !open && setDialog(null)}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
          {dialog?.kind === 'edit' && (
            <EmployeeForm
              key={dialog.employee?.id ?? 'new'}
              employee={dialog.employee}
              onClose={() => setDialog(null)}
            />
          )}
        </DialogContent>
      </Dialog>
      {dialog?.kind === 'hours' && (
        <WeeklyHoursDialog employee={dialog.employee} onClose={() => setDialog(null)} />
      )}
      {dialog?.kind === 'leave' && (
        <LeaveDialog employee={dialog.employee} onClose={() => setDialog(null)} />
      )}
      <ConfirmDialog
        open={dialog?.kind === 'remove'}
        onOpenChange={(open) => !open && setDialog(null)}
        title={`Remove ${dialog?.employee?.fullName}?`}
        description="They disappear from the calendar and staff lists. Past appointments keep their name. Someone with upcoming appointments can't be removed until those are moved."
        confirmLabel="Remove"
        destructive
        onConfirm={() => {
          if (dialog?.kind !== 'remove') return;
          const { employee } = dialog;
          remove.mutate(employee.id, {
            onSuccess: () => toast.success(`${employee.fullName} removed`),
            onError: (error) => toast.error(errorMessage(error)),
          });
        }}
      />
    </div>
  );
}

const employeeSchema = z.object({
  fullName: z.string().trim().min(1, 'Enter the name').max(150),
  branchId: z.string().min(1, 'Choose the home branch'),
  jobTitle: z
    .string()
    .trim()
    .max(100)
    .transform((v) => v || null),
  phone: z
    .string()
    .trim()
    .max(30)
    .transform((v) => v || null),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .refine((v) => !v || z.email().safeParse(v).success, 'Enter a valid email address')
    .transform((v) => v || null),
  userId: z.string().transform((v) => v || null),
  bookable: z.boolean(),
  active: z.boolean(),
  serviceIds: z.array(z.string()),
});

function EmployeeForm({ employee, onClose }: { employee: Employee | null; onClose: () => void }) {
  const branches = useSessionStore((s) => s.me?.branches ?? []);
  const members = useMembers({ status: 'ACTIVE' });
  const services = useServices({ status: 'active' });
  const create = useCreateEmployee();
  const update = useUpdateEmployee();
  const [failure, setFailure] = useState<string | null>(null);
  const {
    register,
    control,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(employeeSchema),
    defaultValues: {
      fullName: employee?.fullName ?? '',
      branchId: employee?.branchId ?? branches[0]?.id ?? '',
      jobTitle: employee?.jobTitle ?? '',
      phone: employee?.phone ?? '',
      email: employee?.email ?? '',
      userId: employee?.userId ?? '',
      bookable: employee?.bookable ?? true,
      active: employee ? employee.status === 'ACTIVE' : true,
      serviceIds: employee?.serviceIds ?? [],
    },
  });

  const pending = create.isPending || update.isPending;
  const onSubmit = handleSubmit(({ active, ...values }) => {
    const input: EmployeeInput = { ...values, status: active ? 'ACTIVE' : 'INACTIVE' };
    const options = {
      onSuccess: () => {
        toast.success(employee ? 'Saved' : `${values.fullName} added`);
        onClose();
      },
      onError: (error: Error) =>
        setFailure(
          applyServerErrors(error, setError, ['fullName', 'branchId', 'phone', 'email', 'userId']),
        ),
    };
    if (employee) update.mutate({ id: employee.id, ...input }, options);
    else {
      const { status: _status, ...created } = input;
      create.mutate(created, options);
    }
  });

  return (
    <form onSubmit={onSubmit} noValidate className="grid gap-5">
      <DialogHeader>
        <DialogTitle>{employee ? `Edit ${employee.fullName}` : 'Add a staff member'}</DialogTitle>
        <DialogDescription>
          Set working hours afterwards from the staff list. Linking a login lets them see their own
          appointments.
        </DialogDescription>
      </DialogHeader>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField id="employee-name" label="Full name" error={errors.fullName?.message}>
          <Input {...register('fullName')} />
        </FormField>
        <FormField id="employee-title" label="Job title">
          <Input placeholder="e.g. Senior stylist" {...register('jobTitle')} />
        </FormField>
        <FormField id="employee-branch" label="Home branch" error={errors.branchId?.message}>
          <NativeSelect {...register('branchId')}>
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </NativeSelect>
        </FormField>
        <FormField id="employee-user" label="Login" error={errors.userId?.message}>
          <NativeSelect {...register('userId')}>
            <option value="">No login</option>
            {/* Keep the current link even when the member list can't be read (users.view). */}
            {employee?.userId && !members.data?.items.some((m) => m.userId === employee.userId) && (
              <option value={employee.userId}>Current login</option>
            )}
            {members.data?.items.map((m) => (
              <option key={m.userId} value={m.userId}>
                {m.fullName} ({m.email})
              </option>
            ))}
          </NativeSelect>
        </FormField>
        <FormField id="employee-phone" label="Phone" error={errors.phone?.message}>
          <Input type="tel" {...register('phone')} />
        </FormField>
        <FormField id="employee-email" label="Email" error={errors.email?.message}>
          <Input type="email" {...register('email')} />
        </FormField>
      </div>

      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">Services they perform</legend>
        <p className="text-xs text-muted-foreground">
          None ticked: they can be booked for any service.
        </p>
        <Controller
          control={control}
          name="serviceIds"
          render={({ field }) => (
            <div className="grid max-h-48 gap-2 overflow-y-auto sm:grid-cols-2">
              {services.data?.items.map((s) => (
                <div key={s.id} className="flex items-center gap-2">
                  <Checkbox
                    id={`svc-${s.id}`}
                    checked={field.value.includes(s.id)}
                    onCheckedChange={(checked) =>
                      field.onChange(
                        checked ? [...field.value, s.id] : field.value.filter((id) => id !== s.id),
                      )
                    }
                  />
                  <Label htmlFor={`svc-${s.id}`} className="font-normal">
                    {s.name}
                  </Label>
                </div>
              ))}
            </div>
          )}
        />
      </fieldset>

      <div className="flex flex-wrap gap-6">
        <Controller
          control={control}
          name="bookable"
          render={({ field }) => (
            <div className="flex items-center gap-2">
              <Checkbox
                id="employee-bookable"
                checked={field.value}
                onCheckedChange={(v) => field.onChange(v === true)}
              />
              <Label htmlFor="employee-bookable" className="font-normal">
                Takes bookings (shown on the calendar)
              </Label>
            </div>
          )}
        />
        {employee && (
          <Controller
            control={control}
            name="active"
            render={({ field }) => (
              <div className="flex items-center gap-2">
                <Checkbox
                  id="employee-active"
                  checked={field.value}
                  onCheckedChange={(v) => field.onChange(v === true)}
                />
                <Label htmlFor="employee-active" className="font-normal">
                  Active
                </Label>
              </div>
            )}
          />
        )}
      </div>
      {failure && <FormAlert>{failure}</FormAlert>}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" disabled={pending}>
          {pending && <Loader2 className="animate-spin" aria-hidden />}
          {employee ? 'Save' : 'Add staff member'}
        </Button>
      </DialogFooter>
    </form>
  );
}
