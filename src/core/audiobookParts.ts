import type { FileVersion } from "../api/playback";

/**
 * A book of several files (#285). Silo lists each file as a version with a `presentation_part_index`
 * (its `presentation_kind` is "audiobook_part" or "multipart"; the demo server sends "multipart"),
 * and keeps the book's position across all of them. These helpers place the parts end to end, so
 * that position can be turned into a part and a time inside it. A port of the parts of Android's
 * AudiobookTimeline (`buildAudiobookTimeline`, `trackIndexAt`, `localTimeFor`) that Hopper uses.
 */
export type BookPart<V extends FileVersion = FileVersion> = { version: V; start: number; duration: number };

const sameId = (a: unknown, b: unknown) => a != null && b != null && String(a) === String(b);

/** A part's length: its probed duration, else the furthest chapter edge. */
function partDuration(version: FileVersion): number {
  const duration = Number(version.duration ?? version.duration_seconds);
  if (Number.isFinite(duration) && duration > 0) return duration;
  const chapterEnd = Math.max(0, ...(version.chapters ?? []).map(chapter => Math.max(chapter.end_seconds ?? 0, chapter.start_seconds ?? 0)));
  return Number.isFinite(chapterEnd) ? chapterEnd : 0;
}

/**
 * The book's parts in order, one file each, or null when the versions are not a book of several
 * parts. Where a part has more than one file, the one in the same variant (`presentation_group_key`)
 * as `preferredFileId` is used, else the first variant every part has, as on Android.
 */
export function bookParts<V extends FileVersion>(versions: readonly V[], preferredFileId?: unknown): BookPart<V>[] | null {
  // Any numbered file is a part, whatever its kind, as Android's audioParts treats them.
  const tagged = versions.filter(version => version.presentation_part_index != null && Number.isInteger(Number(version.presentation_part_index)));
  const byIndex = new Map<number, V[]>();
  for (const version of tagged) {
    const index = Number(version.presentation_part_index);
    byIndex.set(index, [...(byIndex.get(index) ?? []), version]);
  }
  if (byIndex.size < 2) return null;
  const groups = Array.from(byIndex.entries()).sort((a, b) => a[0] - b[0]).map(entry => entry[1]);
  const key = (version: V) => version.presentation_group_key ?? "";
  const complete = (candidate: string) => groups.every(group => group.some(version => key(version) === candidate));
  const preferred = tagged.find(version => sameId(version.file_id, preferredFileId));
  const variant = preferred && complete(key(preferred)) ? key(preferred) : tagged.map(key).find(complete);
  const parts: BookPart<V>[] = [];
  let start = 0;
  for (const group of groups) {
    const version = group.find(candidate => variant != null && key(candidate) === variant) ?? group.find(candidate => sameId(candidate.file_id, preferredFileId)) ?? group[0];
    const duration = partDuration(version);
    // A part with no length can't be played through or placed; it adds nothing to the book.
    if (duration <= 0) continue;
    parts.push({ version, start, duration });
    start += duration;
  }
  return parts.length >= 2 ? parts : null;
}

/** The part a book position falls in, and the time inside it. Past the end is the end of the last part. */
export function partAt<V extends FileVersion>(parts: readonly BookPart<V>[], position: number): { index: number; local: number } {
  const at = Math.max(0, Number.isFinite(position) ? position : 0);
  const index = parts.findIndex(part => at >= part.start && at < part.start + part.duration);
  if (index >= 0) return { index, local: at - parts[index].start };
  const last = parts.length - 1;
  return { index: last, local: parts[last].duration };
}

export const bookLength = (parts: readonly BookPart[]) => parts.length ? parts[parts.length - 1].start + parts[parts.length - 1].duration : 0;
