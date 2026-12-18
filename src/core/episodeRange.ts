/**
 * A season row whose one video plays several consecutive episodes, such as a file named S12E15-E16
 * (#261, Android's EpisodeRange). Silo lists it once, as its first episode, with the last number in
 * `IndexNumberEnd` and the later episodes in `SpannedEpisodes`.
 */
import type { SiloItem, SpannedEpisode } from "../types";

type Row = Pick<SiloItem, "Id" | "IndexNumber" | "IndexNumberEnd" | "SpannedEpisodes" | "Name" | "Overview">;

/** The last episode the row plays, or undefined for a single episode. */
export function rangeEnd(row: Pick<SiloItem, "IndexNumber" | "IndexNumberEnd">): number | undefined {
  return row.IndexNumberEnd != null && row.IndexNumber != null && row.IndexNumberEnd > row.IndexNumber ? row.IndexNumberEnd : undefined;
}

/** "–E16" after a code, or "" for a single episode. `pad` zero-pads the number as the code does. */
export function rangeSuffix(row: Pick<SiloItem, "IndexNumber" | "IndexNumberEnd">, pad = 0): string {
  const end = rangeEnd(row);
  return end == null ? "" : `–E${String(end).padStart(pad, "0")}`;
}

/** How many episodes the row plays, when more than one: its "2 episodes" tag. */
export function episodeCount(row: Pick<SiloItem, "IndexNumber" | "IndexNumberEnd" | "SpannedEpisodes">): number | undefined {
  if (rangeEnd(row) == null) return undefined;
  return 1 + (row.SpannedEpisodes?.length ?? 0);
}

/** The row in `rows` whose video also plays episode `id`, when that episode is folded into it. */
export function anchorOf<T extends Row>(rows: T[], id: string | undefined): T | undefined {
  if (!id) return undefined;
  return rows.find(row => row.SpannedEpisodes?.some(part => part.Id === id));
}

/**
 * The row's description with each later episode's own, when they differ. Android shows a tab per
 * episode; here the full text (the overview popup) lists them in turn, and the hero's three lines
 * show the first. Undefined when there is nothing to add.
 */
export function combinedOverview(row: Row): string | undefined {
  const parts: Array<Pick<SpannedEpisode, "IndexNumber" | "Name" | "Overview">> = [{ IndexNumber: row.IndexNumber ?? 0, Name: row.Name, Overview: row.Overview }, ...(row.SpannedEpisodes ?? [])];
  if (rangeEnd(row) == null || parts.length < 2) return undefined;
  const first = (row.Overview ?? "").trim();
  if (!parts.slice(1).some(part => (part.Overview ?? "").trim() !== first)) return undefined;
  return parts.map(part => [`E${part.IndexNumber}${part.Name ? ` · ${part.Name}` : ""}`, (part.Overview ?? "").trim()].filter(Boolean).join("\n")).join("\n\n");
}
