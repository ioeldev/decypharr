import { repairTime } from '../../../repair-presentation';
import { numberValue, objectValue, stringValue, type JsonObject } from '@/shared/api/json-response';
import RecordDetails from '@/shared/components/record-details';
import RepairListRow from '../../../components/repair-list-row';
import RepairStatus from '../../../components/repair-status';
import RepairDiagnostics from '../../../components/repair-diagnostics';

export default function RunHistoryRow({ run }: { run: JsonObject }) {
  const startedAt = stringValue(run.started_at);
  const source = stringValue(run.source);
  const stats = objectValue(run.stats);
  const report = objectValue(run.library_report);
  const title = report.targeted ? 'Library recheck' : runTitle(source);
  const summary = Object.entries(stats)
    .filter(
      ([name, count]) =>
        numberValue(count) > 0 && !['candidates', 'skipped_fresh', 'healthy'].includes(name),
    )
    .slice(0, 4)
    .map(([name, count]) => `${numberValue(count).toLocaleString()} ${name.replaceAll('_', ' ')}`)
    .join(' · ');

  return (
    <RepairListRow
      label={`run ${stringValue(run.id) || startedAt}`}
      title={
        <div>
          <h3 className="truncate" title={source}>
            {title}
          </h3>
          <p className="text-xs font-normal text-muted-foreground">{repairTime(startedAt)}</p>
        </div>
      }
      description={
        report.repairs_held ? 'Automatic repairs held' : summary || stringValue(run.stage)
      }
      status={<RepairStatus status={stringValue(run.status)} />}
    >
      {report.repairs_held ? (
        <p className="text-destructive">
          Automatic repairs held. Review the audit results before replacing files.
        </p>
      ) : null}
      <RecordDetails value={{ ...stats, ...report }} />
      <RepairDiagnostics value={run} />
    </RepairListRow>
  );
}

function runTitle(source: string): string {
  if (source.startsWith('fix-broken:')) return 'Broken entry repair';

  const mode = source.startsWith('library-audit') ? 'Library audit' : 'Provider check';
  if (source.includes(':auto-repair')) return `${mode} · automatic repair`;
  if (source.includes(':no-auto-repair')) return `${mode} · check only`;

  return source ? mode : 'Health check';
}
