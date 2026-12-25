import { expect, test } from 'bun:test';
import {
  brokenEntryLabel,
  failureLabel,
  isLibraryEntry,
  mediaLabel,
  repairTime,
} from './repair-presentation';

test('library and provider failures stay distinguishable', () => {
  expect(isLibraryEntry({ entry_name: 'library:123' })).toBe(true);
  expect(isLibraryEntry({ entry_name: 'release' })).toBe(false);
  expect(failureLabel('library_target_missing')).toBe('File or symlink target missing');
  expect(failureLabel('Provider refused the request')).toBe('Provider refused the request');
});

test('titles use library paths and keep filenames if episode numbers are unavailable', () => {
  const file = { arr_kind: 'sonarr', source_path: '/tv/Show/Season 3/Show.S03E01E02.1080p.mkv' };
  expect(brokenEntryLabel({ library_file: file })).toBe('Show · S03E01E02');
  expect(mediaLabel({ ...file, source_path: '/tv/Show/Season 3/special.mkv' }, 'special.mkv')).toBe(
    'special.mkv',
  );
  expect(
    mediaLabel(
      { arr_kind: 'radarr', source_path: '/movies/Arrival (2016)/release.mkv' },
      'release.mkv',
    ),
  ).toBe('Arrival (2016)');
});

test('missing retry dates never show a year-one timestamp', () => {
  expect(repairTime('0001-01-01T00:00:00Z')).toBe('—');
  expect(repairTime(null)).toBe('—');
});
