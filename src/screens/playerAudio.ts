import { isAddedDirectAudio, isDirectPlay, type AudioTrack, type FileVersion, type PlaybackPlan } from "../api/playback";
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

/** How long a direct-played file with DTS or TrueHD gets to start. A normal start takes 1.4 to 4.1 s (docs/PERFORMANCE.md). */
export const ADDED_AUDIO_START_MS = 20_000;

/** Whether the plan plays a file as it is with DTS or TrueHD, on the word of the browser or the viewer. */
export function playsAddedAudio(plan: Pick<PlaybackPlan, "delivery" | "effective_recipe" | "source">): boolean {
  return isDirectPlay(plan as PlaybackPlan) && Boolean(plan.source?.video_codec) && isAddedDirectAudio(plan.effective_recipe?.audio_codec);
}

/**
 * Whether such a file never got going in that time: the TV's player hasn't opened it, or opened it
 * and shows no frame though nobody paused it. A file held on its first frame by a pause (the
 * viewer's or a Watch Party's) is not stuck.
 */
export function addedAudioStuck(state: { started: boolean; opening: boolean; paused: boolean }): boolean {
  return !state.started && (state.opening || !state.paused);
}

/** The line under the title: an audiobook's authors, else the year. */
export function nowPlayingByline(item: Pick<SiloItem, "AudiobookAuthorNames" | "Author" | "ProductionYear">): string | undefined {
  return item.AudiobookAuthorNames?.trim() || item.Author?.trim() || (item.ProductionYear ? String(item.ProductionYear) : undefined);
}

/**
 * The audio track the player shows as playing. Silo chooses the track (#321): the plan's
 * `selected_tracks.audio`, else the watch detail's `effective_audio_track_index`, which from settings
 * revision 35 is the title's original language when the profile asks for it or sets no language.
 * Without either, the file's default-flagged track, then the first, as the server falls back. The
 * player never picks by language, so a dub in the viewer's language never wins over the original.
 * A track with no `index` is known by its place in the list (#127).
 */
export function currentAudioTrack<T extends Pick<AudioTrack, "index" | "default">>(tracks: T[], plannedIndex: number | undefined, effectiveIndex: number | undefined): T {
  const chosen = plannedIndex != null && Number.isFinite(plannedIndex) ? plannedIndex : effectiveIndex;
  return tracks.find((track, i) => (track.index ?? i) === chosen) ?? tracks.find(track => track.default) ?? tracks[0];
}
