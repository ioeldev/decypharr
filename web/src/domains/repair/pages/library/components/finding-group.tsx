import { ChevronRight, Tv } from 'lucide-react';
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/shared/components/ui/collapsible';
import { stringValue } from '@/shared/api/json-response';
import { seriesLabel, type LibraryFinding as Finding } from '../library-findings';
import LibraryFinding from './library-finding';

type FindingGroupProps = { findings: Finding[]; maxRetries: number };

export default function FindingGroup({ findings, maxRetries }: FindingGroupProps) {
  const first = findings[0];
  if (!first) return null;

  const isSeries = first.file.arr_kind === 'sonarr';
  const label = isSeries ? seriesLabel(first) : first.label;
  const rows = findings.map((finding, index) => (
    <LibraryFinding
      key={stringValue(finding.health?.entry_name) || `${stringValue(finding.job?.id)}-${index}`}
      finding={finding}
      isGrouped={isSeries && findings.length > 1}
      maxRetries={maxRetries}
    />
  ));

  if (!isSeries || findings.length === 1)
    return (
      <section
        className="overflow-hidden rounded-2xl border bg-card shadow-[var(--panel-shadow)]"
        aria-label={label}
      >
        {rows}
      </section>
    );

  return (
    <Collapsible defaultOpen asChild>
      <section
        className="overflow-hidden rounded-2xl border bg-card shadow-[var(--panel-shadow)]"
        aria-label={label}
      >
        <CollapsibleTrigger className="group/season flex w-full flex-wrap items-center gap-3 px-5 py-3.5 text-left text-sm hover:bg-muted">
          <ChevronRight className="size-4 transition-transform group-data-[state=open]/season:rotate-90" />
          <Tv className="size-4 shrink-0 text-muted-foreground" />
          <span className="min-w-0 truncate font-semibold">{label}</span>
          <span className="text-xs text-muted-foreground">
            Season {first.season ?? 'unknown'} · {findings.length} files on this page
          </span>
          <span className="ml-auto hidden text-xs text-muted-foreground sm:inline">
            {stringValue(first.file.arr_name)}
          </span>
        </CollapsibleTrigger>
        <CollapsibleContent className="border-t bg-muted/35">{rows}</CollapsibleContent>
      </section>
    </Collapsible>
  );
}
