import { playbackEditions, resolutionHeight, type AudioTrack, type FileVersion, type WatchDetail } from "../api/playback";
import { catalogAutoSubtitleCandidates, imageSubtitle, subtitleLanguageKey } from "./autoSubtitle";

/** The 1080p file that plays instead of a 4K one, with the viewer's tracks found again in it. */
export type LowerVersion = { version: FileVersion; audioIndex?: number; subtitleIndex: number };

export const is4kFile = (version: Pick<FileVersion, "resolution"> | undefined) => resolutionHeight(version?.resolution) >= 1800;

function sameAudio(from: FileVersion, to: FileVersion, index: number | undefined): number | undefined {
  if (index == null) return undefined;
  const indexed = (track: AudioTrack, position: number) => track.index ?? position;
  const wanted = from.audio_tracks?.find((track, position) => indexed(track, position) === index);
  const language = subtitleLanguageKey(wanted?.language);
  const tracks = (to.audio_tracks ?? []).map((track, position) => ({ track, index: indexed(track, position) }));
  const inLanguage = language ? tracks.filter(({ track }) => subtitleLanguageKey(track.language) === language) : [];
  return (inLanguage.find(({ track }) => track.title && track.title === wanted?.title) ?? inLanguage[0])?.index;
}

/** -1 is off, as a start takes it. Text comes before an image track, which Silo has to burn in. */
function sameSubtitle(from: FileVersion, to: FileVersion, index: number | undefined): number {
  if (index == null || index < 0) return -1;
  const wanted = catalogAutoSubtitleCandidates(from.subtitle_tracks ?? []).find(track => track.selectionIndex === index);
  const language = subtitleLanguageKey(wanted?.language);
  if (!wanted || !language) return -1;
  const found = catalogAutoSubtitleCandidates(to.subtitle_tracks ?? [])
    .filter(track => subtitleLanguageKey(track.language) === language && Boolean(track.forced) === Boolean(wanted.forced))
    .sort((left, right) => Number(imageSubtitle(left)) - Number(imageSubtitle(right)));
  return found[0]?.selectionIndex ?? -1;
}

/**
 * Direct Play on Preferred never has a 4K picture transcoded: where the 4K file can't play as it is,
 * the best file up to 1080p of the same edition plays instead. Null when `version` isn't 4K, is a
 * later part of a film in several files, or has no such file beside it.
 */
export function lowerVersion(detail: Pick<WatchDetail, "versions" | "playback_variants"> | null | undefined, version: FileVersion | undefined, audioIndex?: number, subtitleIndex?: number): LowerVersion | null {
  if (!detail || !version || !is4kFile(version)) return null;
  const edition = playbackEditions(detail.versions, detail.playback_variants).find(entry => entry.versions.some(file => String(file.file_id) === String(version.file_id)));
  let lower: FileVersion | undefined;
  for (const file of edition?.versions ?? []) {
    const height = resolutionHeight(file.resolution);
    if (height > 0 && height <= 1080 && height > resolutionHeight(lower?.resolution)) lower = file;
  }
  return lower ? { version: lower, audioIndex: sameAudio(version, lower, audioIndex), subtitleIndex: sameSubtitle(version, lower, subtitleIndex) } : null;
}
