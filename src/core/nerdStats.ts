import type { AudioTrack, VideoTrack } from "../api/playback";
import { frameRateLabel } from "./frameRate";

/**
 * The live figures of the player's stats panel (the Stats button). The TV's own player fetches a file
 * played directly, so no bytes can be counted here: how fast it arrives is read from the buffer growing,
 * in seconds of film, times the film's average bitrate. That makes it an estimate, and the panel says so.
 */
const WINDOW_MS = 20_000;
/** Shorter than this, one burst says more than the link does. */
const MIN_WINDOW_MS = 4_000;

/** How fast the film arrives, over the last twenty seconds. */
export class ArrivalRate {
  private samples: Array<{ at: number; end: number }> = [];

  /** After a jump the next range is new, and nothing in it arrived since the last look. */
  restart() { this.samples = []; }

  /** `end`: where the buffer at the playhead ends, in seconds of film; null when nothing there is buffered. */
  sample(at: number, end: number | null) {
    const last = this.samples[this.samples.length - 1];
    if (end == null || (last && end < last.end - 0.5)) { this.restart(); if (end == null) return; }
    this.samples.push({ at, end });
    while (this.samples.length > 2 && at - this.samples[0].at > WINDOW_MS) this.samples.shift();
  }

  /** In kbps, or null until there is enough to go on. */
  kbps(filmKbps: number | undefined): number | null {
    const first = this.samples[0];
    const last = this.samples[this.samples.length - 1];
    if (!filmKbps || filmKbps <= 0 || !first || last.at - first.at < MIN_WINDOW_MS) return null;
    return Math.max(0, last.end - first.end) * filmKbps * 1000 / (last.at - first.at);
  }
}

/** Times the picture stopped to wait for more film. A start, a seek and the viewer's own pause don't count. */
export class StallCounter {
  count = 0;
  private stoppedMs = 0;
  private since: number | null = null;
  /** True from a start or a seek until the picture moves again. */
  private expected = true;

  restart() { this.count = 0; this.stoppedMs = 0; this.since = null; this.expected = true; }
  seeking(at: number) { this.playing(at); this.expected = true; }
  waiting(at: number, paused: boolean) {
    if (this.expected || paused || this.since != null) return;
    this.count += 1;
    this.since = at;
  }
  playing(at: number) {
    if (this.since != null) this.stoppedMs += at - this.since;
    this.since = null;
    this.expected = false;
  }
  milliseconds(at: number) { return this.stoppedMs + (this.since == null ? 0 : at - this.since); }
}

/** "82.4 Mbps", "640 kbps". */
export function bitrateLabel(kbps: number | null | undefined): string {
  if (kbps == null || !Number.isFinite(kbps) || kbps <= 0) return "";
  return kbps >= 1000 ? `${(kbps / 1000).toFixed(1)} Mbps` : `${Math.round(kbps)} kbps`;
}

/** "56.8 GB", in the thousands disks and Silo count in. */
export function fileSizeLabel(bytes: number | undefined): string {
  if (!bytes || bytes <= 0) return "";
  return bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.round(bytes / 1e6)} MB`;
}

export function stallsLabel(count: number, ms: number): string {
  return count ? `${count} · ${(ms / 1000).toFixed(1)} s in all` : "None";
}

const joined = (parts: Array<string | undefined | false>) => parts.filter(Boolean).join(" · ");
const key = (value: string | undefined) => value?.trim().toLowerCase() ?? "";
/** The name of a code, or the code itself: these rows leave nothing out because it is unfamiliar. */
const named = (names: Record<string, string>, value: string | undefined) => {
  const code = key(value);
  return !code || code === "unknown" || code === "unspecified" ? "" : Object.prototype.hasOwnProperty.call(names, code) ? names[code] : value!.trim();
};

const VIDEO_CODECS: Record<string, string> = { hevc: "HEVC", h265: "HEVC", h264: "H.264", avc: "H.264", av1: "AV1", vp9: "VP9", vc1: "VC-1", mpeg2video: "MPEG-2", mpeg4: "MPEG-4" };
const AUDIO_CODECS: Record<string, string> = { truehd: "Dolby TrueHD", eac3: "Dolby Digital Plus", ac3: "Dolby Digital", dts: "DTS", aac: "AAC", flac: "FLAC", opus: "Opus", mp3: "MP3", vorbis: "Vorbis", alac: "ALAC" };
const PRIMARIES: Record<string, string> = { bt2020: "BT.2020", bt709: "BT.709", smpte432: "Display P3", smpte431: "DCI-P3", smpte170m: "BT.601", bt470bg: "BT.601 (PAL)" };
const TRANSFERS: Record<string, string> = { smpte2084: "PQ (ST 2084)", "arib-std-b67": "HLG", bt709: "BT.709", "bt2020-10": "BT.2020", "bt2020-12": "BT.2020", smpte170m: "BT.601" };
const MATRICES: Record<string, string> = { bt2020nc: "BT.2020 NCL", bt2020c: "BT.2020 CL", bt709: "BT.709", smpte170m: "BT.601", bt470bg: "BT.601", ictcp: "ICtCp", gbr: "RGB" };
const RANGES: Record<string, string> = { tv: "Limited", limited: "Limited", pc: "Full", full: "Full" };

/** Levels are written the way each codec's own standard numbers them. */
function levelLabel(codec: string, level: number | undefined): string {
  if (level == null || !(level > 0)) return "";
  if (codec === "HEVC") return `Level ${Number((level / 30).toFixed(1)).toFixed(1)}`;
  if (codec === "H.264") return `Level ${(level / 10).toFixed(1)}`;
  if (codec === "AV1") return `Level ${2 + (level >> 2)}.${level & 3}`;
  return `Level ${level}`;
}

/** "10-bit 4:2:0", from ffmpeg's name for the pixels ("yuv420p10le"). */
function sampleLabel(pixels: string | undefined, bits: number | undefined): string {
  const found = /^(?:yuvj?|p)(4[0-4][0-4])p?(\d+)?/.exec(key(pixels));
  const depth = bits || Number(found?.[2]) || (found ? 8 : 0);
  return [depth ? `${depth}-bit` : "", found ? found[1].split("").join(":") : ""].filter(Boolean).join(" ");
}

/** "HEVC Main 10 · Level 5.1 · 10-bit 4:2:0". */
export function videoFormat(track: VideoTrack | undefined, codec?: string): string {
  const name = named(VIDEO_CODECS, track?.codec || codec);
  return joined([[name, named({}, track?.profile)].filter(Boolean).join(" "), levelLabel(name, track?.level), sampleLabel(track?.pixel_format, track?.bit_depth)]);
}

/** "3840 × 2160 · 23.976 fps". */
export function pictureSize(width: number | undefined, height: number | undefined, rate: string | number | undefined, interlaced = false): string {
  return joined([width && height ? `${width} × ${height}` : "", frameRateLabel(Number(rate)), interlaced && "Interlaced"]);
}

/** "BT.2020 · PQ (ST 2084) · BT.2020 NCL · Limited": primaries, transfer, matrix, range. */
export function colourFormat(track: VideoTrack | undefined): string {
  return joined([named(PRIMARIES, track?.color_primaries), named(TRANSFERS, track?.color_transfer), named(MATRICES, track?.color_space), named(RANGES, track?.color_range)]);
}

/** "Dolby Vision Profile 7.6 · Level 6"; without Dolby Vision, "HDR10+", "HDR10", "HLG" or "SDR". */
export function dynamicRange(track: VideoTrack | undefined): string {
  if (!track) return "";
  if (track.dv_profile) {
    return joined([
      `Dolby Vision Profile ${track.dv_profile}${track.dv_bl_compat_id ? `.${track.dv_bl_compat_id}` : ""}`,
      track.dv_level ? `Level ${track.dv_level}` : "",
      track.hdr10_plus && "HDR10+"
    ]);
  }
  if (track.hdr10_plus) return "HDR10+";
  const transfer = key(track.color_transfer);
  return transfer === "smpte2084" ? "HDR10" : transfer === "arib-std-b67" ? "HLG" : transfer ? "SDR" : "";
}

/** What a Dolby Vision base layer is by itself, by its compatibility id: what a TV without Dolby Vision shows. */
const BASE_LAYERS: Record<number, string> = { 1: "HDR10", 2: "SDR", 4: "HLG", 6: "HDR10" };

/**
 * What a Dolby Vision file is made of, in words: "Base picture (HDR10) + enhancement layer + dynamic
 * metadata (RPU)". Full (FEL) and minimal (MEL) enhancement layers are told apart only where Silo does.
 */
export function dolbyVisionLayers(track: VideoTrack | undefined): string {
  if (!track?.dv_profile) return "";
  const base = BASE_LAYERS[track.dv_bl_compat_id ?? 0];
  const kind = key(track.dv_enhancement_layer);
  return [
    track.dv_bl_present && `Base picture${base ? ` (${base})` : ""}`,
    track.dv_el_present && (kind === "fel" ? "full enhancement layer (FEL)" : kind === "mel" ? "minimal enhancement layer (MEL)" : "enhancement layer"),
    track.dv_rpu_present && "dynamic metadata (RPU)"
  ].filter(Boolean).join(" + ");
}

/** "Dolby TrueHD + Dolby Atmos", "DTS-HD MA", "AAC LC": the profile says it all where it names the family. */
export function audioFormat(track: AudioTrack | undefined): string {
  const codec = named(AUDIO_CODECS, track?.codec);
  const profile = named({}, track?.profile);
  return /dolby|dts/i.test(profile) ? profile : [codec, profile].filter(Boolean).join(" ");
}

/** "7.1 · 48 kHz · 24-bit · 3,198 kbps". */
export function audioSamples(track: AudioTrack | undefined): string {
  if (!track) return "";
  return joined([
    track.layout?.replace(/\(.*\)/, "") || (track.channels ? `${track.channels} channels` : ""),
    track.sample_rate ? `${track.sample_rate / 1000} kHz` : "",
    track.bit_depth ? `${track.bit_depth}-bit` : "",
    track.bitrate ? `${Math.round(track.bitrate).toLocaleString("en-US")} kbps` : ""
  ]);
}
