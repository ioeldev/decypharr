import { useQuery } from '@tanstack/react-query';
import { CalendarClock } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Skeleton } from '@/shared/components/ui/skeleton';
import { repairHistoryQuery, repairStatusQuery, repairConfigQuery } from '../../../repair.queries';
import { repairTime } from '../../../repair-presentation';
import { latestLibraryAudit } from '../audit-report';
import LatestAudit from './latest-audit';
import RecoveryOverview from './recovery-overview';
import AuditOutcome from './audit-outcome';

export default function AuditOverview() {
  const history = useQuery({ ...repairHistoryQuery(), select: latestLibraryAudit });
  const status = useQuery(repairStatusQuery());
  const config = useQuery(repairConfigQuery());
  const scheduled = status.data?.enabled && config.data?.library_audit;
  const nextRun = status.data?.next_run_at;

  return (
    <div className="flex min-w-0 flex-col gap-3">
      <div className="grid gap-2 sm:gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        {history.isPending ? <Skeleton className="min-h-44 rounded-2xl" /> : null}
        {history.isError ? <p role="alert">{history.error.message}</p> : null}
        {history.isSuccess ? <LatestAudit audit={history.data} /> : null}
        <RecoveryOverview />
      </div>
      {history.data ? <AuditOutcome run={history.data} /> : null}
      {status.data && config.data ? (
        <Link
          to="/settings?tab=repair"
          className="flex w-fit items-center gap-2 text-xs text-muted-foreground hover:underline"
        >
          <CalendarClock className="size-3.5" />
          {scheduled && nextRun
            ? `Next library audit · ${repairTime(nextRun)}`
            : 'No library audit scheduled · Repair settings'}
        </Link>
      ) : null}
    </div>
  );
}
