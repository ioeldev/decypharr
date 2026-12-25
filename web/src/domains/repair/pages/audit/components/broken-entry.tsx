import { Link } from 'react-router-dom';
import { ArrowRight, LibraryBig, Server, RefreshCw, Wrench } from 'lucide-react';
import { Button } from '@/shared/components/ui/button';
import {
  brokenEntryLabel,
  failureLabel,
  isLibraryEntry,
  repairTime,
} from '../../../repair-presentation';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { request } from '@/shared/api/client';
import { stringValue, type JsonObject } from '@/shared/api/json-response';
import { DropdownMenuItem } from '@/shared/components/ui/dropdown-menu';
import RowActions from '@/shared/components/row-actions';
import ActionMessage from '@/shared/components/action-message';
import RepairListRow from '../../../components/repair-list-row';
import RepairStatus from '../../../components/repair-status';
import RepairDiagnostics from '../../../components/repair-diagnostics';
import { repairKeys } from '../../../repair.queries';

export default function BrokenEntry({ entry }: { entry: JsonObject }) {
  const queryClient = useQueryClient();
  const name = stringValue(entry.entry_name);
  const label = brokenEntryLabel(entry);
  const isLibrary = isLibraryEntry(entry);
  const Icon = isLibrary ? LibraryBig : Server;
  const filename = stringValue(entry.display_name) || name;
  const action = useMutation({
    mutationFn: async (operation: 'recheck' | 'repair'): Promise<string> => {
      if (operation === 'recheck') {
        await request(`api/repair/health/${encodeURIComponent(name)}/check`, { method: 'POST' });
        return 'Recheck requested.';
      }

      await request('api/repair/fix', { method: 'POST', json: { names: [entry.entry_name] } });
      return 'Repair requested.';
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: repairKeys.all }),
  });

  function requestRepair(): void {
    if (
      !confirm(
        `Request repair for ${label}? Your repair settings may replace files or an entire season.`,
      )
    )
      return;

    action.mutate('repair');
  }

  return (
    <RepairListRow
      label={label}
      title={
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-destructive/10 text-destructive">
            <Icon className="size-[18px]" />
          </span>
          <div className="min-w-0">
            <h3 className="truncate" title={filename}>
              {label}
            </h3>
            <p className="text-xs font-normal text-muted-foreground">
              {isLibrary ? 'Library audit' : 'Provider check'}
            </p>
          </div>
        </div>
      }
      description={failureLabel(entry.failure_reason)}
      status={<RepairStatus status="broken" />}
      actions={
        <RowActions label={label} disabled={action.isPending}>
          <DropdownMenuItem onSelect={() => action.mutate('recheck')}>Recheck</DropdownMenuItem>
          <DropdownMenuItem onSelect={requestRepair}>Repair</DropdownMenuItem>
        </RowActions>
      }
      feedback={<ActionMessage state={action} />}
    >
      <p className="break-words">{failureLabel(entry.failure_reason)}</p>
      <p className="text-xs text-muted-foreground">
        Last checked: {repairTime(entry.last_checked_at)}
      </p>
      <p className="break-all text-xs text-muted-foreground">{filename}</p>
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          variant="outline"
          disabled={action.isPending}
          onClick={() => action.mutate('recheck')}
        >
          <RefreshCw data-icon="inline-start" />
          Recheck
        </Button>
        <Button size="sm" disabled={action.isPending} onClick={requestRepair}>
          <Wrench data-icon="inline-start" />
          Repair…
        </Button>
        {isLibrary ? (
          <Button size="sm" variant="outline" asChild>
            <Link to="/repair/library" state={{ findingSearch: filename }}>
              Find in library
              <ArrowRight data-icon="inline-end" />
            </Link>
          </Button>
        ) : null}
      </div>
      <RepairDiagnostics value={entry} />
    </RepairListRow>
  );
}
