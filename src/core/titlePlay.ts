import type { WatchDetail } from "../api/playback";
import type { SiloItem } from "../types";

/** Titles Play can start straight from a card. Seasons, collections, box sets and people only open. */
const PLAYABLE = new Set(["Movie", "Series", "Episode", "AudioBook"]);

/** Whether the card is for something Play can start (#439). */
export function cardPlays(item: SiloItem): boolean {
  return !item.CollectionCard && !item.BoxSet && PLAYABLE.has(item.Type ?? "");
}

/** A card's item with the title read laid over it, keeping what the read leaves out. */
export function withTitleRead(item: SiloItem, read: SiloItem): SiloItem {
  // Catalog items carry an explicit `UserData: undefined` when they have no user state;
  // spreading that over the rail item would wipe its resume position.
  const defined = Object.fromEntries(Object.entries(read).filter(([, value]) => value !== undefined));
  return { ...item, ...defined, UserData: { ...item.UserData, ...read.UserData } };
}

export type TitleStart = {
  /** The saved position and the length, in seconds; 0 when unknown. */
  position: number;
  duration: number;
  canResume: boolean;
  /** An audiobook listened to the end. */
  finished: boolean;
  /** What Play passes to the player. Undefined leaves an audiobook's start to the player. */
  startPosition: number | undefined;
};

/**
 * Where a title's Play starts, for its page and for the Play in a card's menu (#439).
 * /watch is the authoritative resume position (the player starts from it), so it is preferred over
 * whatever the card or catalog item happened to carry. `cleared`: marked watched just now.
 */
export function titleStart(item: SiloItem, watch: Pick<WatchDetail, "versions" | "user_data"> | null | undefined, cleared = false): TitleStart {
  const position = cleared ? 0 : watch?.user_data?.position_seconds ?? (item.UserData?.PlaybackPositionTicks ?? 0) / 10_000_000;
  const duration = (item.RunTimeTicks ?? 0) / 10_000_000
    || (watch?.versions.find(version => version.duration)?.duration ?? 0);
  const canResume = position > 30 && duration > 0 && position < duration - 5;
  const audiobook = item.Type === "AudioBook";
  const finished = audiobook && (item.UserData?.Played === true || duration > 0 && position > 0 && position >= duration - 5);
  const startPosition = canResume ? position : audiobook && !finished ? undefined : 0;
  return { position, duration, canResume, finished, startPosition };
}
