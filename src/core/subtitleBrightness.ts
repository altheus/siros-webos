import type { PlaybackPlan } from "../api/playback";

/**
 * Subtitle brightness per dynamic range (#262): `playback.subtitle_brightness`, settings revision
 * 32. Each range is 10..100 %, default 100. Dimming scales a colour's red, green and blue and keeps
 * its alpha, so the text stays solid (lowering opacity lets the picture show through the letters).
 */
export type SubtitleRange = "sdr" | "hdr" | "dolbyVision";
export type SubtitleBrightness = Record<SubtitleRange, number>;

export const SUBTITLE_BRIGHTNESS_KEY = "playback.subtitle_brightness";
export const SUBTITLE_RANGES: SubtitleRange[] = ["sdr", "hdr", "dolbyVision"];
export const SUBTITLE_RANGE_LABELS: Record<SubtitleRange, string> = { sdr: "SDR", hdr: "HDR", dolbyVision: "Dolby Vision" };
export const DEFAULT_SUBTITLE_BRIGHTNESS: SubtitleBrightness = { sdr: 100, hdr: 100, dolbyVision: 100 };
const MIN = 10;
const MAX = 100;

function rangeValue(value: unknown, fallback: number) {
  return typeof value === "number" && Number.isInteger(value) && value >= MIN && value <= MAX ? value : fallback;
}

/** A stored or served value, sparse or whole, as a string or an object. A range missing or out of bounds is 100. */
export function parseSubtitleBrightness(value: unknown): SubtitleBrightness {
  let raw = value;
  if (typeof raw === "string") {
    try { raw = JSON.parse(raw); } catch { return DEFAULT_SUBTITLE_BRIGHTNESS; }
  }
  if (!raw || typeof raw !== "object") return DEFAULT_SUBTITLE_BRIGHTNESS;
  const ranges = raw as Partial<Record<SubtitleRange, unknown>>;
  return { sdr: rangeValue(ranges.sdr, MAX), hdr: rangeValue(ranges.hdr, MAX), dolbyVision: rangeValue(ranges.dolbyVision, MAX) };
}

/** Picker steps, brightest first, 10 apart; a stored value between steps is kept in the list. */
export function brightnessChoices(current: number): number[] {
  const steps = new Set<number>();
  for (let value = MAX; value >= MIN; value -= 10) steps.add(value);
  if (Number.isInteger(current) && current >= MIN && current <= MAX) steps.add(current);
  return Array.from(steps).sort((a, b) => b - a);
}

export const isDefaultBrightness = (value: SubtitleBrightness) => SUBTITLE_RANGES.every(range => value[range] === MAX);

/** What the TV can show, for clamping the range a plan delivers. `known` false means no answer: trust the plan. */
export type DisplayRanges = { known: boolean; hdr: boolean; dolbyVision: boolean };

/**
 * The range of the picture on screen, from what the plan delivers (its claims, else the delivered
 * recipe's `dynamic_range`, else the source's when the file is played as it is), checked against
 * what the TV shows, as Android TV's SubtitleDynamicRangeResolver does with its decoder's reading.
 * A Dolby Vision picture on a TV without Dolby Vision is shown in its HDR10 base, and HDR on an SDR
 * screen is shown as SDR.
 */
export function subtitleRangeForPlan(plan: Partial<Pick<PlaybackPlan, "claims" | "effective_recipe" | "source" | "delivery">> | undefined, display: DisplayRanges): SubtitleRange {
  const delivered = plannedRange(plan);
  if (!display.known || delivered === "sdr") return delivered;
  if (delivered === "dolbyVision") return display.dolbyVision ? "dolbyVision" : display.hdr ? "hdr" : "sdr";
  return display.hdr ? "hdr" : "sdr";
}

function plannedRange(plan: Partial<Pick<PlaybackPlan, "claims" | "effective_recipe" | "source" | "delivery">> | undefined): SubtitleRange {
  const video = plan?.claims?.video;
  if (video?.dolby_vision) return "dolbyVision";
  if (video?.hdr10 || video?.hdr10_plus || video?.hlg) return "hdr";
  const label = plan?.effective_recipe?.dynamic_range || (plan?.delivery === "original_http" ? plan?.source?.dynamic_range : undefined);
  return rangeFromLabel(label);
}

/** A plan's `dynamic_range` label: `sdr`, `hdr10`, `hdr10_plus`, `hlg`, `dolby_vision`, or a spelling of one. */
export function rangeFromLabel(label: string | undefined): SubtitleRange {
  const value = label?.trim().toLowerCase() ?? "";
  if (/dolby|^dv|dovi/.test(value)) return "dolbyVision";
  if (/hdr|hlg|pq|st2084/.test(value)) return "hdr";
  return "sdr";
}

/** `#rrggbb` with red, green and blue scaled to `percent`, as `rgba()` at `opacity` (0..100). */
export function dimmedRgba(hex: string, percent: number, opacity = 100) {
  const match = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  const alpha = Math.min(100, Math.max(0, opacity)) / 100;
  if (!match) return `rgba(0,0,0,${alpha})`;
  const scale = Math.min(MAX, Math.max(MIN, percent)) / 100;
  const n = parseInt(match[1], 16);
  const channel = (shift: number) => Math.round((n >> shift & 255) * scale);
  return `rgba(${channel(16)},${channel(8)},${channel(0)},${alpha})`;
}
