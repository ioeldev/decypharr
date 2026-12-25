import { numberValue, objectValue, stringValue, type JsonObject } from '@/shared/api/json-response';
import { failureLabel } from '../../repair-presentation';

export function latestLibraryAudit(runs: JsonObject[]): JsonObject | undefined {
  return runs.find(
    (run) =>
      stringValue(run.source).startsWith('library-audit') &&
      run.status !== 'running' &&
      objectValue(run.library_report).targeted !== true,
  );
}

export function auditOutcome(run: JsonObject) {
  const stats = objectValue(run.stats);
  const report = objectValue(run.library_report);
  const broken = numberValue(stats.broken);
  const queued = numberValue(stats.queued);
  const restored = numberValue(stats.restored);
  const unknown = numberValue(stats.unknown);
  const review = Math.max(0, broken - restored - queued) + unknown;

  return {
    hasReport: typeof report.new_broken === 'number',
    newBroken: numberValue(report.new_broken),
    readableAgain: numberValue(report.readable_again),
    timeouts: numberValue(report.timeouts),
    skipped: numberValue(stats.skipped_season),
    retries: numberValue(report.retried),
    queued,
    restored,
    review,
    repairsHeld: report.repairs_held === true,
    checkOnly: report.auto_repair === false,
  };
}

export function auditWarning(run: JsonObject): string {
  if (run.status === 'cancelled')
    return 'This audit stopped early. Run a new check to cover the remaining files.';
  if (run.status === 'failed') {
    const code = stringValue(run.error).split(':')[0];
    if (code === 'library_io_busy' || code === 'library_read_timeout')
      return 'Library reads stalled. Check the mount and provider, then run another audit.';
    if (code === 'library_mount_unavailable' || code === 'library_mount_not_configured')
      return failureLabel(code);

    return 'Open run history to see why the audit could not finish.';
  }

  const report = objectValue(run.library_report);
  if (report.repairs_held === true) {
    const readLimit = numberValue(report.suspect_limit);
    if (readLimit > 0) {
      const stats = objectValue(run.stats);
      const suspect = numberValue(stats.broken) + numberValue(stats.unknown);
      return `${suspect.toLocaleString()} of ${numberValue(stats.probed).toLocaleString()} reads failed or were inconclusive. The safety threshold was ${readLimit.toLocaleString()}. Check the mount and provider before requesting repairs.`;
    }

    const affected = numberValue(report.repair_scope);
    const scopeLimit = numberValue(report.repair_scope_limit);
    if (affected > 0 && scopeLimit > 0)
      return `Replacing the affected movies and seasons could change ${affected.toLocaleString()} files. The safety threshold was ${scopeLimit.toLocaleString()}. Review these titles before requesting repairs.`;

    if (affected > 0)
      return `Repairs could affect ${affected.toLocaleString()} files across the selected seasons and movies. Check the affected titles before replacing files.`;

    return 'Too many reads failed or were inconclusive. Check the mount and provider before requesting repairs.';
  }

  return '';
}
