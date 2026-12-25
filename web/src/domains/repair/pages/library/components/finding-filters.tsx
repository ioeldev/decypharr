import { NativeSelect, NativeSelectOption } from '@/shared/components/ui/native-select';
import { Archive, CircleCheck, CircleAlert, CircleHelp, Clock3, Layers, RefreshCw, Unlink } from 'lucide-react';
import { cn } from '@/shared/lib/classes';
import type { FindingCounts, FindingFilter } from '../library-findings';

const categories = [
  { value: 'all', label: 'All findings', icon: Layers, color: 'text-foreground' },
  { value: 'broken', label: 'Broken', icon: Unlink, color: 'text-destructive' },
  { value: 'inconclusive', label: 'Inconclusive', icon: CircleHelp, color: 'text-warning-foreground' },
  { value: 'attention', label: 'Needs review', icon: CircleAlert, color: 'text-destructive' },
  { value: 'pending', label: 'Pending', icon: Clock3, color: 'text-warning-foreground' },
  { value: 'active', label: 'Recovering', icon: RefreshCw, color: 'text-info-foreground' },
  { value: 'resolved', label: 'Resolved', icon: CircleCheck, color: 'text-success-foreground' },
  { value: 'archived', label: 'Archived', icon: Archive, color: 'text-muted-foreground' },
] as const;

const filterDescriptions: Record<FindingFilter, string> = {
  all: 'Findings from all audits, excluding archived files.',
  broken: 'Confirmed failures awaiting repair. Follow replacement requests under Pending or Recovering.',
  inconclusive: 'Decypharr could not verify these files. The next audit will try again. An uncertain read alone cannot trigger a replacement.',
  attention: 'Review the recovery error or the read check after import.',
  pending: 'These recovery jobs are queued or waiting for their next attempt.',
  active: 'Replacement searches, downloads, imports and read checks in progress.',
  resolved: 'Readable files passed a direct check. Pack verified means another episode in the imported season passed.',
  archived: 'Sonarr or Radarr no longer lists these files. Their last known results are kept for reference.',
};

type FindingFiltersProps = {
  counts?: FindingCounts;
  filter: FindingFilter;
  onChange: (filter: FindingFilter) => void;
};

export default function FindingFilters({ counts, filter, onChange }: FindingFiltersProps) {
  const totals = counts
    ? { ...counts, all: counts.broken + counts.inconclusive + counts.attention + counts.pending + counts.active + counts.resolved }
    : undefined;

  return (
    <>
      <NativeSelect
        className="min-w-0 flex-1 sm:hidden [&_select]:pr-8 [&_select]:pl-2.5 [&_select]:text-sm"
        aria-label="Finding status"
        value={filter}
        onChange={(event) => {
          const match = categories.find((category) => category.value === event.target.value);
          if (match) onChange(match.value);
        }}
      >
        {categories.map(({ value, label }) => (
          <NativeSelectOption key={value} value={value}>
            {label}
            {totals ? ` (${totals[value]})` : ''}
          </NativeSelectOption>
        ))}
      </NativeSelect>
      <fieldset className="hidden min-w-0 flex-wrap gap-2 sm:flex sm:basis-full">
        <legend className="sr-only">Finding status</legend>
        {categories.map(({ value, label, icon: Icon, color }) => (
          <label
            key={value}
            className={cn(
              'inline-flex min-h-9 items-center gap-2 rounded-full border px-3 text-[13px] font-medium transition-colors has-focus-visible:ring-2 has-focus-visible:ring-ring',
              filter === value
                ? 'border-foreground bg-foreground text-background'
                : 'bg-card text-muted-foreground hover:bg-muted hover:text-foreground',
            )}
          >
            <input
              type="radio"
              name="finding-status"
              className="sr-only"
              checked={filter === value}
              onChange={() => onChange(value)}
            />
            <Icon className={cn('size-3.5 shrink-0', filter !== value && color)} />
            <span>{label}</span>
            {totals ? (
              <span className="text-xs tabular-nums opacity-80">
                {totals[value].toLocaleString()}
              </span>
            ) : null}
          </label>
        ))}
      </fieldset>
      <p className="basis-full text-xs text-muted-foreground">{filterDescriptions[filter]}</p>
    </>
  );
}
