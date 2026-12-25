// Arr IDs are not episode numbers. Use filenames only when episode metadata is missing.
export function filenameEpisode(filename: string): string | undefined {
  const match = filename.match(
    /(?:^|[ ._-])(S\d+[ ._-]*E\d+(?:(?:[ ._-]*E|[ ._-]*-[ ._-]*E?)\d+)*)(?=$|[ ._-])/i,
  );
  if (match?.[1]) return match[1].replace(/[ ._]/g, '').toUpperCase();

  const alternate = filename.match(/(?:^|[ ._-])(\d+)x(\d+)(?=$|[ ._-])/i);
  if (alternate)
    return `S${String(Number(alternate[1])).padStart(2, '0')}E${String(Number(alternate[2])).padStart(2, '0')}`;

  return undefined;
}
