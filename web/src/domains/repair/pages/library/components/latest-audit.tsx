import { ArrowUpRight, CircleAlert, CircleHelp, ScanLine } from 'lucide-react';
import { Link } from 'react-router-dom';
import { numberValue, objectValue, type JsonObject } from '@/shared/api/json-response';
import { repairTime } from '../../../repair-presentation';
import { auditReadPercentage } from '../library-findings';

export default function LatestAudit({ audit }: { audit?: JsonObject }) {
  const stats = objectValue(audit?.stats);
  const checked = numberValue(stats.probed);
  const candidates = numberValue(stats.candidates);
  const percent = audit?.status === 'completed' ? auditReadPercentage(stats) : null;

  return (
    <section className="audit-summary @container relative isolate flex min-w-0 items-center justify-between gap-2 overflow-hidden rounded-2xl p-4 sm:p-5 lg:px-7 lg:py-6">
      <div className="flex min-w-0 flex-1 flex-col gap-2 sm:gap-4">
        <div className="flex items-center gap-2 text-sm font-medium">
          <ScanLine className="size-[18px] text-[var(--signal)]" />
          <h2 className="tracking-normal">
            {audit?.trigger === 'scheduled' ? 'Last scheduled audit' : 'Last library audit'}
          </h2>
          <Link
            className="rounded-md p-1 hover:bg-white/10"
            to="/repair?view=history"
            aria-label="View audit history"
          >
            <ArrowUpRight className="size-4" />
          </Link>
        </div>
        {audit ? (
          <>
            <div>
              <p className="flex flex-wrap items-baseline gap-2">
                <strong className="text-3xl font-semibold sm:text-4xl tracking-[-0.05em]">
                  {checked.toLocaleString()}
                </strong>
                <span className="text-sm text-white/75">
                  {candidates > checked
                    ? `of ${candidates.toLocaleString()} checked`
                    : 'files checked'}
                </span>
              </p>
              <p className="mt-1 text-xs text-white/70">
                {repairTime(audit.completed_at || audit.started_at)}
              </p>
            </div>
            <div className="flex flex-wrap gap-x-2 gap-y-1 text-xs font-medium sm:gap-x-4">
              <span className="flex items-center gap-1.5">
                <CircleAlert className="size-3.5 text-[#ff97a2]" />
                {numberValue(stats.broken).toLocaleString()} broken
              </span>
              <span className="flex items-center gap-1.5">
                <CircleHelp className="size-3.5 text-[#f9c97f]" />
                {numberValue(stats.unknown).toLocaleString()} inconclusive
              </span>
            </div>
          </>
        ) : (
          <p className="max-w-60 text-sm text-white/75">
            Run a library audit to check your imported files. Results will appear here.
          </p>
        )}
      </div>
      <div className="relative hidden size-24 shrink-0 place-content-center text-center @min-[296px]:grid @sm:size-32 @lg:size-36">
        <div
          className="audit-gauge absolute inset-0 rounded-full"
          aria-hidden="true"
          style={{
            background: `conic-gradient(var(--signal) ${percent ?? 0}%, rgb(255 255 255 / 14%) 0)`,
          }}
        />
        <strong className="text-base font-semibold tracking-tight @sm:text-2xl">
          {percent === null ? '—' : `${percent}%`}
        </strong>
        <span className="text-[11px] text-white/75 @sm:text-xs">Readable</span>
      </div>
      {percent !== null ? (
        <span className="text-sm font-semibold text-[var(--signal)] @min-[296px]:hidden">
          {percent}% readable
        </span>
      ) : null}
    </section>
  );
}
