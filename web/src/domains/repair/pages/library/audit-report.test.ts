import { expect, test } from 'bun:test';
import { auditOutcome, auditWarning, latestLibraryAudit } from './audit-report';

const audit = {
  status: 'completed',
  source: 'library-audit:ignore-last-checked',
  stats: { broken: 7, unknown: 2, restored: 1, queued: 4, skipped_season: 7 },
  library_report: { new_broken: 3, readable_again: 8, auto_repair: true, timeouts: 1 },
};

test('a failed sweep remains visible after a single-file recheck', () => {
  const failed = { ...audit, status: 'failed', error: 'library_io_busy: all workers busy' };
  const last = latestLibraryAudit([
    { ...audit, status: 'running' },
    { ...audit, library_report: { targeted: true } },
    { ...audit, source: 'arr' },
    failed,
    audit,
  ]);
  expect(last).toBe(failed);
  expect(auditWarning(failed)).toContain('stalled');
  expect(auditWarning({ ...audit, status: 'cancelled' })).toContain('stopped early');
});

test('the review count excludes queued and immediately restored files', () => {
  expect(auditOutcome(audit)).toMatchObject({
    newBroken: 3,
    restored: 1,
    queued: 4,
    review: 4,
    readableAgain: 8,
    timeouts: 1,
    skipped: 7,
  });
  const held = { ...audit, library_report: { ...audit.library_report, repairs_held: true } };
  expect(auditWarning(held)).toContain('Check the mount');
  expect(auditWarning(audit)).toBe('');
  expect(auditOutcome({ stats: audit.stats }).hasReport).toBe(false);
});

test('season impact warning distinguishes affected files from failed reads', () => {
  const library_report = { ...audit.library_report, repairs_held: true, repair_scope: 120 };
  expect(auditWarning({ ...audit, library_report })).toContain('120 files');
});
