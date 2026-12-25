import { RotateCw, ListChecks } from 'lucide-react';
import { statusLabel } from '../../components/repair-status';
import { useSearchParams, Link } from 'react-router-dom';
import LoadingState from '@/shared/components/loading-state';
import { Button } from '@/shared/components/ui/button';
import { NativeSelectOption, NativeSelect } from '@/shared/components/ui/native-select';
import { repairKeys, recoveryJobsQuery } from '../../repair.queries';
import { useState } from 'react';
import { request } from '../../../../shared/api/client';
import { stringValue } from '../../../../shared/api/json-response';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import ActionMessage from '../../../../shared/components/action-message';
import Pagination from '../../../../shared/components/pagination';
import { Empty, EmptyHeader, EmptyTitle } from '@/shared/components/ui/empty';
import RecoveryQueue from '../../components/recovery-queue';
import RecoveryJob from './components/recovery-job';
import ManualRecovery from './components/manual-recovery';
import ClearRepairQueue from './components/clear-repair-queue';
import BindingIndex from './components/binding-index';

export default function RecoveryPage() {
  const [parameters] = useSearchParams();
  const jobId = parameters.get('job');
  const jobs = useQuery(recoveryJobsQuery());
  const [filter, setFilter] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [selected, setSelected] = useState(new Set<string>());
  const queryClient = useQueryClient();
  const action = useMutation({
    mutationFn: (operation: () => Promise<string>) => operation(),
    onSettled: () => queryClient.invalidateQueries({ queryKey: repairKeys.all }),
  });
  const filtered =
    jobs.data !== undefined
      ? jobs.data.filter((job) => (jobId ? job.id === jobId : !filter || job.status === filter))
      : [];
  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const visible = filtered.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  const completedIds = visible
    .filter((job) => ['ready', 'failed', 'cancelled'].includes(stringValue(job.status)))
    .map((job) => stringValue(job.id));

  return (
    <div className="flex flex-col gap-5">
      <RecoveryQueue />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-xl font-semibold">Job activity</h2>
        {jobId ? (
          <Button variant="outline" asChild>
            <Link to="/repair/reacquire">Show all jobs</Link>
          </Button>
        ) : (
          <ClearRepairQueue />
        )}
      </div>
      {jobId ? null : (
        <div className="flex flex-wrap items-center gap-2">
          <NativeSelect
            aria-label="Job status"
            value={filter}
            onChange={(event) => {
              setFilter(event.target.value);
              setPage(1);
            }}
          >
            <NativeSelectOption value="">All statuses</NativeSelectOption>
            {[
              'queued',
              'resolving',
              'invalidating',
              'blocklisting',
              'searching',
              'waiting_for_grab',
              'waiting_for_download',
              'waiting_for_import',
              'retry_scheduled',
              'needs_attention',
              'ready',
              'failed',
              'cancelled',
            ].map((status) => (
              <NativeSelectOption key={status} value={status}>
                {statusLabel(status)}
              </NativeSelectOption>
            ))}
          </NativeSelect>
          <NativeSelect
            aria-label="Jobs per page"
            value={pageSize}
            onChange={(event) => {
              setPageSize(Number(event.target.value));
              setPage(1);
            }}
          >
            {[10, 25, 50].map((size) => (
              <NativeSelectOption key={size} value={size}>
                {size} per page
              </NativeSelectOption>
            ))}
          </NativeSelect>
          <Button
            onClick={() => void jobs.refetch()}
            aria-label="Refresh jobs"
            variant="outline"
            size="icon"
          >
            <RotateCw />
          </Button>
          {completedIds.length > 0 ? (
            <Button
              onClick={() => setSelected(new Set(completedIds))}
              variant="outline"
              className="sm:ml-auto"
            >
              <ListChecks data-icon="inline-start" /> Select completed on page
            </Button>
          ) : null}
          {selected.size > 0 ? (
            <>
              <Button onClick={() => setSelected(new Set())} variant="secondary" size="sm">
                Clear selection
              </Button>
              <Button
                disabled={selected.size === 0 || action.isPending}
                onClick={() => {
                  if (!confirm(`Delete ${selected.size} selected job records?`)) return;
                  action.mutate(async () => {
                    await request('api/arr/reacquire/jobs', {
                      method: 'DELETE',
                      json: { ids: [...selected] },
                    });
                    setSelected(new Set());
                    return 'Job records deleted.';
                  });
                }}
                variant="destructive"
                size="sm"
              >
                Delete selected ({selected.size})
              </Button>
            </>
          ) : null}
        </div>
      )}
      <ActionMessage state={action} />
      {jobs.data !== undefined && jobs.error?.message ? (
        <p role="alert">{jobs.error?.message}</p>
      ) : null}
      {jobs.isPending ? <LoadingState label="Loading jobs…" /> : null}
      {jobs.isError && !jobs.data ? <p role="alert">{jobs.error.message}</p> : null}
      <div className="min-w-0 overflow-hidden rounded-2xl border bg-card">
        {jobs.data && visible.length === 0 ? (
          <Empty>
            <EmptyHeader>
              <EmptyTitle>
                {jobId ? 'This recovery job is no longer available.' : 'No matching jobs'}
              </EmptyTitle>
            </EmptyHeader>
          </Empty>
        ) : null}
        {visible.map((job) => (
          <RecoveryJob
            key={stringValue(job.id)}
            job={job}
            isSelected={selected.has(stringValue(job.id))}
            isFocused={Boolean(jobId)}
            onSelect={(isSelected) => {
              const next = new Set(selected);
              if (isSelected) next.add(stringValue(job.id));
              if (!isSelected) next.delete(stringValue(job.id));
              setSelected(next);
            }}
          />
        ))}
      </div>
      <Pagination page={currentPage} totalPages={totalPages} onChange={setPage} />
      <details className="rounded-lg border bg-card">
        <summary className="cursor-pointer px-5 py-4 text-sm font-medium">
          Request a replacement manually
        </summary>
        <div className="border-t">
          <ManualRecovery />
        </div>
      </details>
      <details className="rounded-lg border bg-card">
        <summary className="cursor-pointer px-5 py-4 text-sm font-medium">
          Arr binding index
        </summary>
        <div className="border-t">
          <BindingIndex />
        </div>
      </details>
    </div>
  );
}
