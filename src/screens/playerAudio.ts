import type { FileVersion } from "../api/playback";
import type { SiloItem } from "../types";

/** Item types that are sound only. */
const AUDIO_TYPES = new Set(["audio", "musicalbum", "music", "track", "audiobook"]);

/**
 * Whether the player shows the now-playing view instead of a picture (#253): the item is a
 * music track or audiobook, or its file has audio and no video.
 */
export function isAudioOnly(type: string | undefined, version: Pick<FileVersion, "codec_video" | "audio_tracks"> | undefined): boolean {
  if (type && AUDIO_TYPES.has(type.toLowerCase())) return true;
  return version != null && !version.codec_video?.trim() && Boolean(version.audio_tracks?.length);
}

/** The line under the title: an audiobook's authors, else the year. */
export function nowPlayingByline(item: Pick<SiloItem, "AudiobookAuthorNames" | "Author" | "ProductionYear">): string | undefined {
  return item.AudiobookAuthorNames?.trim() || item.Author?.trim() || (item.ProductionYear ? String(item.ProductionYear) : undefined);
}
