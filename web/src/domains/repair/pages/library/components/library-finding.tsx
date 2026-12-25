import { cn } from '@/shared/lib/classes';
import { ArrowRight, CornerDownRight, Film, Tv, RefreshCw, Wrench } from 'lucide-react';
import { Button } from '@/shared/components/ui/button';
import RecoverySteps from '../../../components/recovery-steps';
import { failureLabel, mediaLabel, repairTime } from '../../../repair-presentation';
import RowActions from '@/shared/components/row-actions';
import { DropdownMenuItem, DropdownMenuSeparator } from '@/shared/components/ui/dropdown-menu';
import RepairListRow from '../../../components/repair-list-row';
import RepairStatus from '../../../components/repair-status';
import RepairDiagnostics from '../../../components/repair-diagnostics';
import { repairKeys } from '../../../repair.queries';
import { Link } from 'react-router-dom';
import { appUrl, request } from '../../../../../shared/api/client';
import { stringValue, numberValue } from '../../../../../shared/api/json-response';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import ActionMessage from '../../../../../shared/components/action-message';
import { findingChangedAt, type LibraryFinding as Finding } from '../library-findings';

export default function LibraryFinding({
  finding,
  isGrouped,
  maxRetries,
}: {
  finding: Finding;
  isGrouped: boolean;
  maxRetries: number;
}) {
  const queryClient = useQueryClient();
  const action = useMutation({
    mutationFn: changeFinding,
    onSettled: () => queryClient.invalidateQueries({ queryKey: repairKeys.all }),
  });
  const { health, job, file } = finding;
  const isPackVerified = finding.category === 'resolved' && finding.verifiedByPack === true;
  const isActive =
    job !== null && !['ready', 'failed', 'cancelled'].includes(stringValue(job.status));
  const isPaused = Boolean(health?.library_paused || job?.paused);
  const canRetry =
    job?.status === 'retry_scheduled' ||
    (job?.status === 'needs_attention' &&
      ['no_download', 'search_error'].includes(stringValue(job.retryReason)));
  const canRepair =
    health?.status === 'broken' && !isPackVerified && !health.library_removed && !isActive && !health.library_paused;
  const link = new URLSearchParams({
    arr: stringValue(file.arr_name),
    media: String(numberValue(file.media_id)),
  });
  async function changeFinding(
    operation: 'retry' | 'pause' | 'resume' | 'recheck' | 'repair',
  ): Promise<string> {
    const jobPath = `api/arr/reacquire/jobs/${encodeURIComponent(stringValue(job?.id))}`;
    const name = stringValue(health?.entry_name);
    if (operation === 'retry') {
      if (health?.library_paused)
        await request('api/repair/library/action', {
          method: 'POST',
          json: { name, action: 'resume' },
        });
      await request(`${jobPath}/retry`, { method: 'POST', json: {} });
      return 'Retry requested.';
    }
    if (operation === 'pause' || operation === 'resume') {
      if (isActive)
        await request(`${jobPath}/pause`, {
          method: 'POST',
          json: { paused: operation === 'pause' },
        });
      if (health)
        await request('api/repair/library/action', {
          method: 'POST',
          json: { name, action: operation },
        });
      return `${operation === 'pause' ? 'Suspension' : 'Resume'} requested.`;
    }
    await request('api/repair/library/action', {
      method: 'POST',
      json: { name, action: operation },
    });
    return 'Action requested.';
  }
  const jobStatus = stringValue(job?.status);
  const isResolved = finding.category === 'resolved';
  const isArchived = finding.category === 'archived';
  const skippedEpisodes = finding.skippedEpisodes ?? 0;
  const failedImportCheck = jobStatus === 'ready' && finding.category === 'attention';
  const isImported = jobStatus === 'ready' && finding.category === 'active';
  const jobId = stringValue(job?.id);
  const title = mediaLabel(file, finding.label);
  const Icon = file.arr_kind === 'sonarr' ? Tv : Film;
  let status = jobStatus || stringValue(health?.status) || 'pending';
  if (finding.category === 'broken') status = 'broken';
  if (finding.category === 'inconclusive') status = 'unknown';
  if (isArchived) status = 'archived';
  if (failedImportCheck) status = 'needs_attention';
  if (isResolved) status = isPackVerified ? 'pack_verified' : 'readable';
  if (isPaused) status = 'suspended';

  function requestRepair(): void {
    if (
      !confirm(
        `Request repair for ${title}? Sonarr or Radarr may remove and replace files according to your repair settings.`,
      )
    )
      return;

    action.mutate('repair');
  }

  const reason = health?.failure_reason
    ? failureLabel(health.failure_reason)
    : 'Awaiting a library read';
  const isPackSample = jobId !== '' && health?.pack_sample_job_id === jobId;
  const readResult = health?.status === 'healthy' ? 'Read check passed' : reason;
  const readSummary = isPackSample ? `Pack sample · ${readResult}` : readResult;
  const skippedLabel = skippedEpisodes === 1 ? '1 episode skipped' : `${skippedEpisodes} episodes skipped`;
  const previousRead = skippedEpisodes > 0 ? `${skippedLabel} · ${readSummary}` : readSummary;
  const diagnosis = isPackVerified ? 'Another episode in this pack passed the read check' : previousRead;
  const readState = isResolved ? 'verified' : 'pending';
  const jobLink = `/repair/reacquire?job=${encodeURIComponent(jobId)}`;
  const changedAt = findingChangedAt(finding);

  return (
    <RepairListRow
      label={finding.label}
      title={
        <div className="flex min-w-0 items-center gap-3">
          {isGrouped ? (
            <CornerDownRight className="ml-5 size-4 shrink-0 text-muted-foreground" />
          ) : (
            <span
              className={cn(
                'grid size-10 shrink-0 place-items-center rounded-xl',
                file.arr_kind === 'sonarr'
                  ? 'bg-info-foreground/10 text-info-foreground'
                  : 'bg-warning-foreground/10 text-warning-foreground',
              )}
            >
              <Icon className="size-[18px]" />
            </span>
          )}
          <div className="min-w-0">
            <h3 className="truncate font-semibold" title={finding.label}>
              {title}
            </h3>
            {isGrouped ? null : (
              <p className="truncate text-xs font-normal text-muted-foreground">
                {stringValue(file.arr_name)}
              </p>
            )}
          </div>
        </div>
      }
      description={isImported ? 'Awaiting read check' : stringValue(job?.lastError) || diagnosis}
      status={<RepairStatus status={status} />}
      actions={
        <RowActions label={finding.label} disabled={action.isPending}>
          {health ? (
            <DropdownMenuItem onSelect={() => action.mutate('recheck')}>Recheck</DropdownMenuItem>
          ) : null}
          {canRetry ? (
            <DropdownMenuItem onSelect={() => action.mutate('retry')}>Retry Now</DropdownMenuItem>
          ) : null}
          {canRepair ? <DropdownMenuItem onSelect={requestRepair}>Repair</DropdownMenuItem> : null}
          {(health || isActive) && !isArchived ? (
            <DropdownMenuItem onSelect={() => action.mutate(isPaused ? 'resume' : 'pause')}>
              {isPaused ? 'Resume' : 'Suspend'}
            </DropdownMenuItem>
          ) : null}
          <DropdownMenuSeparator />
          {jobId ? (
            <DropdownMenuItem asChild>
              <Link to={jobLink}>View recovery job</Link>
            </DropdownMenuItem>
          ) : null}
          <DropdownMenuItem asChild>
            <a href={appUrl(`api/repair/library/media?${link}`)} target="_blank" rel="noreferrer">
              Open in Arr
            </a>
          </DropdownMenuItem>
        </RowActions>
      }
      feedback={<ActionMessage state={action} />}
    >
      {job && !isArchived ? (
        <RecoverySteps status={jobStatus} readState={isPackVerified ? 'pack' : readState} />
      ) : null}
      {isImported ? null : <p className="break-words">{diagnosis}</p>}
      {skippedEpisodes > 0 ? (
        <p>Whole-season replacement is enabled. The audit stopped checking this season at the first confirmed failure. Skipped episodes keep their previous read results.</p>
      ) : null}
      {isPackSample ? (
        <p>One episode was sampled after import. Other episodes keep their own read results.</p>
      ) : null}
      {isPackVerified ? (
        <p>This episode has not been tested individually since import. Use Recheck to test it now.</p>
      ) : null}
      {job?.lastError ? (
        <p className="break-words text-destructive">{stringValue(job.lastError)}</p>
      ) : null}
      {isImported ? (
        <p>Replacement imported. A successful read will resolve this finding.</p>
      ) : null}
      <dl className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-3">
        <div>
          <dt className="text-muted-foreground">Changed</dt>
          <dd>{changedAt ? new Date(changedAt).toLocaleString() : '—'}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Attempts</dt>
          <dd>
            {numberValue(job?.retryCount)}/{maxRetries}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Next attempt</dt>
          <dd>{repairTime(job?.retryAt)}</dd>
        </div>
      </dl>
      <p className="break-all text-xs text-muted-foreground">{stringValue(file.source_path)}</p>
      <div className="flex flex-wrap gap-2">
        {health ? (
          <Button
            size="sm"
            variant="outline"
            disabled={action.isPending}
            onClick={() => action.mutate('recheck')}
          >
            <RefreshCw data-icon="inline-start" />
            Recheck
          </Button>
        ) : null}
        {canRepair ? (
          <Button size="sm" disabled={action.isPending} onClick={requestRepair}>
            <Wrench data-icon="inline-start" />
            Repair…
          </Button>
        ) : null}
        {jobId ? (
          <Button size="sm" variant="outline" asChild>
            <Link to={jobLink}>
              View recovery job
              <ArrowRight data-icon="inline-end" />
            </Link>
          </Button>
        ) : null}
      </div>
      <RepairDiagnostics value={{ health, job, file }} />
    </RepairListRow>
  );
}
