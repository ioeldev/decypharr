import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  CheckCircle2,
  Unlink,
  CircleHelp,
  ScanLine,
  Timer,
  MinusCircle,
  Square,
} from 'lucide-react';
import LoadingState from '@/shared/components/loading-state';
import ActionMessage from '@/shared/components/action-message';
import { Button } from '@/shared/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  CardAction,
} from '@/shared/components/ui/card';
import { objectValue, numberValue, stringValue } from '@/shared/api/json-response';
import { request } from '@/shared/api/client';
import { cn } from '@/shared/lib/classes';
import { repairKeys, repairStatusQuery } from '../../../repair.queries';
import RunHistoryRow from './run-history-row';
import { presentRun } from '../run-presentation';

const healthMetrics = [
  { status: 'healthy', icon: CheckCircle2, label: 'Healthy', color: 'text-success-foreground' },
  { status: 'broken', icon: Unlink, label: 'Broken', color: 'text-destructive' },
  { status: 'repairing', icon: ScanLine, label: 'Repairing', color: 'text-info-foreground' },
  { status: 'stale', icon: Timer, label: 'Needs recheck', color: 'text-warning-foreground' },
  { status: 'unknown', icon: CircleHelp, label: 'Inconclusive', color: 'text-muted-foreground' },
  {
    status: 'unsupported',
    icon: MinusCircle,
    label: 'Unsupported',
    color: 'text-muted-foreground',
  },
];

export default function AuditStatus({ activeOnly }: { activeOnly: boolean }) {
  const status = useQuery(repairStatusQuery());
  const queryClient = useQueryClient();
  const action = useMutation({
    mutationFn: () => request('api/repair/stop', { method: 'POST' }).then(() => 'Stop requested.'),
    onSettled: () => queryClient.invalidateQueries({ queryKey: repairKeys.all }),
  });

  if (status.isPending) return <LoadingState label="Loading health status…" />;
  if (status.isError && !status.data) return <p role="alert">{status.error.message}</p>;

  const snapshot = status.data;
  if (activeOnly && !snapshot.active_run) return null;

  const counts = objectValue(snapshot.health_counts);
  const nextRun = stringValue(snapshot.next_run_at);
  const nextRunMs = Date.parse(nextRun);
  const schedule = Number.isFinite(nextRunMs)
    ? `Next scheduled check · ${new Date(nextRunMs).toLocaleString()}`
    : 'No upcoming check scheduled.';

  return (
    <Card>
      <CardHeader className="max-sm:flex max-sm:flex-col">
        <CardTitle>
          <h2>All health checks</h2>
        </CardTitle>
        <CardDescription>
          {snapshot.enabled
            ? schedule
            : 'Scheduled checks are off. Run a health check whenever you need one.'}
        </CardDescription>
        {snapshot.active_run ? (
          <CardAction>
            <Button
              variant="outline"
              size="sm"
              disabled={action.isPending}
              onClick={() => action.mutate()}
            >
              <Square data-icon="inline-start" />
              Stop check
            </Button>
          </CardAction>
        ) : null}
      </CardHeader>
      <CardContent className="flex min-w-0 flex-col gap-4">
        {status.isError ? (
          <p role="alert">{status.error.message} Showing the last received data.</p>
        ) : null}
        <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-6">
          {healthMetrics.map(({ status, label, color, icon: Icon }) => (
            <div key={status} className="flex flex-col gap-2 rounded-xl bg-muted/60 p-3">
              <dt className="flex items-center gap-2 text-xs text-muted-foreground">
                <Icon className={cn('size-4', color)} />
                {label}
              </dt>
              <dd className="text-2xl font-semibold tracking-tight tabular-nums">
                {numberValue(counts[status]).toLocaleString()}
              </dd>
            </div>
          ))}
        </dl>
        {snapshot.active_run ? (
          <section
            aria-label="Active health check"
            className="rounded-lg border border-info-foreground/30 bg-info-foreground/5"
          >
            <RunHistoryRow run={presentRun(objectValue(snapshot.active_run))} />
          </section>
        ) : null}
        <ActionMessage state={action} />
      </CardContent>
    </Card>
  );
}
