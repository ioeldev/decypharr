import { useQuery } from '@tanstack/react-query';
import { ArrowUpRight, Workflow } from 'lucide-react';
import { Link } from 'react-router-dom';
import { numberValue, stringValue } from '@/shared/api/json-response';
import { Skeleton } from '@/shared/components/ui/skeleton';
import { recoveryQueueQuery } from '../../../repair.queries';
import { summarizeRecoveryQueue } from '../../../recovery-queue-presentation';

export default function RecoveryOverview() {
  const queue = useQuery(recoveryQueueQuery());

  if (queue.isPending) return <Skeleton className="min-h-44 rounded-2xl" />;
  if (queue.isError) return <p role="alert">{queue.error.message}</p>;
  if (queue.data.error) return <p role="alert">{stringValue(queue.data.error)}</p>;

  const summary = summarizeRecoveryQueue(queue.data);
  const capacity = numberValue(queue.data.max_active);
  const utilization = capacity > 0 ? Math.min(100, (100 * summary.inFlight) / capacity) : 0;

  return (
    <Link
      to="/repair/reacquire"
      className="group flex min-w-0 flex-col justify-between gap-2 rounded-2xl border bg-card p-4 sm:gap-4 sm:p-5 shadow-[var(--panel-shadow)] transition-colors hover:border-input lg:px-6 lg:py-6"
    >
      <div className="flex flex-wrap items-center gap-2 text-sm font-medium">
        <Workflow className="size-[18px] text-info-foreground" />
        <h2 className="tracking-normal">Recovery queue</h2>
        {queue.data.paused ? <span className="text-xs text-warning-foreground">Paused</span> : null}
        <span className="ml-auto text-xs text-muted-foreground sm:hidden">
          {summary.inFlight} active · {summary.queued} queued
        </span>
        <ArrowUpRight className="size-4 sm:ml-auto text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
      </div>
      <div className="hidden flex-col gap-3 sm:flex">
        <p className="flex items-baseline gap-2">
          <strong className="text-4xl font-semibold tracking-[-0.05em] tabular-nums">
            {summary.inFlight}
          </strong>
          <span className="text-sm text-muted-foreground">
            {capacity ? `of ${capacity} slots active` : 'active jobs'}
          </span>
        </p>
        {capacity > 0 ? (
          <div className="h-2 overflow-hidden rounded-full bg-muted">
            <div
              className="h-full rounded-full bg-info-foreground transition-[width]"
              style={{ width: `${utilization}%` }}
            />
          </div>
        ) : null}
      </div>
      <div className="hidden flex-wrap gap-x-4 sm:flex gap-y-1 text-xs text-muted-foreground">
        <span>
          <strong className="text-foreground">{summary.queued.toLocaleString()}</strong> queued
        </span>
        <span>
          <strong className="text-foreground">{summary.retrying.toLocaleString()}</strong> awaiting
          retry
        </span>
        <span>
          <strong className="text-destructive">{summary.attention.toLocaleString()}</strong> for
          review
        </span>
      </div>
    </Link>
  );
}
