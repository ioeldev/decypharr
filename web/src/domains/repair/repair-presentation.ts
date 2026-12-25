import { filenameEpisode } from './filename-episode';
import { objectValue, stringValue, type JsonObject } from '@/shared/api/json-response';

const reasons: Record<string, string> = {
  library_target_missing: 'File or symlink target missing',
  library_file_too_small: 'File smaller than 64 KiB',
  library_short_read: 'Incomplete file read',
  library_error_document: 'File contains an error page',
  library_mount_unavailable: 'Library mount unavailable',
  library_mount_not_configured: 'Library mount not configured',
  library_directory_unavailable: 'Library folder unavailable',
  library_file_removed_from_arr: 'File removed from Sonarr or Radarr',
  library_read_timeout: 'Read timed out',
  library_open_error: 'Could not open the file',
  library_read_error: 'Could not read the file',
  library_stat_error: 'Could not inspect the file',
  library_inconsistent_read: 'Read checks disagreed',
  library_not_regular: 'Path is not a regular file',
  library_io_busy: 'All read workers are busy',
  library_path_not_absolute: 'Library path must be absolute',
};

export function failureLabel(reason: unknown): string {
  if (typeof reason !== 'string' || !reason) return 'Read validation failed';

  return Object.hasOwn(reasons, reason) ? (reasons[reason] ?? reason) : reason;
}

export function repairTime(value: unknown): string {
  if (typeof value !== 'string' || value.startsWith('0001-')) return '—';

  const timeMs = Date.parse(value);
  if (!Number.isFinite(timeMs)) return '—';

  return new Date(timeMs).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

export function isLibraryEntry(entry: JsonObject): boolean {
  return Boolean(entry.library_file) || stringValue(entry.entry_name).startsWith('library:');
}

export function brokenEntryLabel(entry: JsonObject): string {
  const file = objectValue(entry.library_file);
  const fallback = stringValue(entry.display_name) || stringValue(entry.entry_name);

  return mediaLabel(file, fallback);
}

export function mediaLabel(file: JsonObject, fallback: string): string {
  const libraryPath = stringValue(file.source_path);
  const arrType = stringValue(file.arr_kind);
  if (!libraryPath || !['sonarr', 'radarr'].includes(arrType)) return fallback;

  const parts = libraryPath.replaceAll('\\', '/').split('/').filter(Boolean);
  const parent = parts.at(-2);
  if (!parent) return fallback;
  if (arrType === 'radarr') return parent;

  const episode = filenameEpisode(parts.at(-1) ?? '');
  const series = /^(?:(?:season|saison)\s+\d+|specials)$/i.test(parent) ? parts.at(-3) : parent;
  if (!episode || !series) return fallback;

  return `${series} · ${episode}`;
}
