import { Link } from 'react-router-dom';
import { ShieldAlert } from 'lucide-react';
import type { JsonObject } from '@/shared/api/json-response';
import { Alert, AlertDescription, AlertTitle } from '@/shared/components/ui/alert';
import { auditOutcome, auditWarning } from '../audit-report';

export default function AuditOutcome({ run }: { run: JsonObject }) {
  const summary = auditOutcome(run);
  const warning = auditWarning(run);
  if (!summary.hasReport && !warning) return null;

  const metrics = [
    { label: 'New failures', count: summary.newBroken },
    { label: 'Readable again', count: summary.readableAgain },
    { label: 'Restored immediately', count: summary.restored },
    { label: 'Queued', count: summary.queued },
    { label: 'To review', count: summary.review },
  ];
  const details = [
    summary.checkOnly ? 'Check only' : '',
    summary.skipped ? `${summary.skipped.toLocaleString()} skipped in affected seasons` : '',
    summary.timeouts ? `${summary.timeouts.toLocaleString()} timed out` : '',
    summary.retries ? `${summary.retries.toLocaleString()} retried` : '',
  ].filter(Boolean);

  return (
    <section aria-label="Audit results" className="flex flex-col gap-3">
      {warning ? (
        <Alert variant="destructive">
          <ShieldAlert />
          <AlertTitle>
            {summary.repairsHeld ? 'Automatic repairs held' : 'Incomplete library audit'}
          </AlertTitle>
          <AlertDescription>
            <p>
              {warning}{' '}
              <Link to="/repair?view=history" className="underline">
                Run history
              </Link>
            </p>
          </AlertDescription>
        </Alert>
      ) : null}
      {summary.hasReport ? (
        <div className="flex flex-col gap-2 rounded-2xl border bg-card px-4 py-3 sm:px-6">
          <dl className="flex flex-wrap justify-between gap-x-4 gap-y-2">
            {metrics.map(({ label, count }) => (
              <div key={label} className="flex items-baseline gap-2">
                <dt className="text-xs text-muted-foreground sm:text-sm">{label}</dt>
                <dd className="order-first text-base font-semibold tabular-nums sm:text-lg">
                  {count.toLocaleString()}
                </dd>
              </div>
            ))}
          </dl>
          {details.length ? (
            <p className="text-xs text-muted-foreground">{details.join(' · ')}</p>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
