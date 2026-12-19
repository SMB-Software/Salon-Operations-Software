import { AlertCircle, CheckCircle2, Info } from 'lucide-react';
import { cn } from '@/lib/utils';

const styles = {
  error: {
    icon: AlertCircle,
    className: 'border-destructive/30 bg-destructive/8 text-destructive',
  },
  success: { icon: CheckCircle2, className: 'border-success/30 bg-success/8 text-success' },
  info: { icon: Info, className: 'border-info/30 bg-info/8 text-info' },
} as const;

/** A message above or below a form: server errors, confirmations, notices. */
export function FormAlert({
  tone = 'error',
  children,
  className,
}: {
  tone?: keyof typeof styles;
  children: React.ReactNode;
  className?: string;
}) {
  const { icon: Icon, className: toneClass } = styles[tone];
  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={cn(
        'flex items-start gap-2 rounded-md border px-3 py-2.5 text-sm',
        toneClass,
        className,
      )}
    >
      <Icon className="mt-0.5 size-4 shrink-0" aria-hidden />
      <div className="min-w-0">{children}</div>
    </div>
  );
}
