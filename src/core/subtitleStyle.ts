import { DEFAULT_SUBTITLE_APPEARANCE, type SubtitleAppearance } from "../api/settings";
import { dimmedRgba } from "./subtitleBrightness";

/**
 * How far the box the cues are drawn in moves up from the bottom, as a share of the video's height,
 * so it holds in the small Up Next and credits pictures too. `top` on a relative box, not the
 * `translate` property: that needs Chrome 104, and webOS 6 and 22 ignore it (#482). At Top, larger
 * text moves up less, which leaves room above the last line for about four lines.
 */
const LOWER_THIRD_RISE = 15;
const TOP_RISE: Record<SubtitleAppearance["fontSize"], number> = { small: 80, medium: 78, large: 73, xlarge: 67, xxlarge: 59 };

const SIZE_VH: Record<SubtitleAppearance["fontSize"], number> = { small: 3.2, medium: 4, large: 5, xlarge: 6.4, xxlarge: 8 };

export function parseSubtitleAppearance(value: unknown): SubtitleAppearance {
  let raw: unknown = value;
  if (typeof raw === "string") {
    try { raw = JSON.parse(raw); } catch { raw = null; }
  }
  return raw && typeof raw === "object" ? { ...DEFAULT_SUBTITLE_APPEARANCE, ...(raw as Partial<SubtitleAppearance>) } : DEFAULT_SUBTITLE_APPEARANCE;
}

/** The cue style for `appearance`, its colours dimmed to `brightness` percent (#262): text, outline and box alike. */
export function subtitleCueCss(appearance: SubtitleAppearance, brightness = 100) {
  const outlineColor = dimmedRgba(appearance.textOutlineColor, brightness);
  const outline = appearance.textOutline ? `-1px -1px 0 ${outlineColor},1px -1px 0 ${outlineColor},-1px 1px 0 ${outlineColor},1px 1px 0 ${outlineColor}` : "";
  const shadow = appearance.backgroundStyle === "shadow" ? "0 2px 6px rgba(0,0,0,.95)" : appearance.backgroundStyle === "outline" ? "-2px 0 #000,2px 0 #000,0 -2px #000,0 2px #000" : "";
  const textShadow = [outline, shadow].filter(Boolean).join(",") || "none";
  const background = appearance.backgroundStyle === "box" ? dimmedRgba(appearance.backgroundColor, brightness, appearance.backgroundOpacity) : "transparent";
  const rise = appearance.position === "top" ? TOP_RISE[appearance.fontSize] ?? TOP_RISE.large : appearance.position === "lower-third" ? LOWER_THIRD_RISE : 0;
  return `video.player::-webkit-media-text-track-container { position: relative; top: ${rise ? `-${rise}%` : "0"}; height: 92%; }
  video.player::cue { background-color: transparent; }
  video.player::cue { color: ${dimmedRgba(appearance.fontColor, brightness, appearance.textOpacity)}; font-family: ${appearance.fontFamily}; font-size: ${SIZE_VH[appearance.fontSize] ?? 5}vh; background-color: ${background}; text-shadow: ${textShadow}; }`;
}

export type AppearanceChoice = { label: string; value: string | number | boolean; detail?: string };

export const SUBTITLE_APPEARANCE_FIELDS: Array<[keyof SubtitleAppearance, string]> = [["fontSize", "Font size"], ["fontFamily", "Font family"], ["fontColor", "Font color"], ["textOpacity", "Text opacity"], ["backgroundStyle", "Background style"], ["backgroundColor", "Background color"], ["backgroundOpacity", "Background opacity"], ["textOutline", "Text outline"], ["textOutlineColor", "Outline color"], ["position", "Position"]];

const FONT_COLORS: AppearanceChoice[] = [["#ffffff", "White"], ["#facc15", "Yellow"], ["#22c55e", "Green"], ["#06b6d4", "Cyan"], ["#d946ef", "Magenta"], ["#ef4444", "Red"], ["#3b82f6", "Blue"], ["#9ca3af", "Gray"], ["#000000", "Black"]].map(([value, label]) => ({ label, value }));
const BACKGROUND_COLORS: AppearanceChoice[] = [["#000000", "Black"], ["#374151", "Dark Gray"], ["#1e3a5f", "Navy"], ["#7f1d1d", "Dark Red"], ["#14532d", "Dark Green"]].map(([value, label]) => ({ label, value }));

export const SUBTITLE_APPEARANCE_CHOICES: Record<keyof SubtitleAppearance, AppearanceChoice[]> = {
  fontSize: [["small", "Small"], ["medium", "Medium"], ["large", "Large"], ["xlarge", "X-Large"], ["xxlarge", "XX-Large"]].map(([value, label]) => ({ label, value })),
  fontFamily: [["sans-serif", "Sans-serif"], ["serif", "Serif"], ["monospace", "Monospace"]].map(([value, label]) => ({ label, value })),
  fontColor: FONT_COLORS,
  textOpacity: [25, 50, 75, 100].map(value => ({ label: `${value}%`, value })),
  backgroundColor: BACKGROUND_COLORS,
  backgroundStyle: [["none", "No background"], ["box", "Box"], ["shadow", "Drop Shadow"], ["outline", "Outline"]].map(([value, label]) => ({ label, value })),
  backgroundOpacity: [0, 25, 50, 75, 100].map(value => ({ label: `${value}%`, value })),
  textOutline: [{ label: "On", value: true }, { label: "Off", value: false }],
  textOutlineColor: BACKGROUND_COLORS,
  position: [{ label: "Bottom", value: "bottom" }, { label: "Lower Third", value: "lower-third" }, { label: "Top", value: "top" }]
};

function percentChoices(from: number, current: unknown): AppearanceChoice[] {
  const steps = new Set<number>();
  for (let value = from; value <= 100; value += 5) steps.add(value);
  if (typeof current === "number") steps.add(current);
  return Array.from(steps).sort((a, b) => a - b).map(value => ({ label: `${value}%`, value }));
}

export function settingsAppearanceChoices(key: keyof SubtitleAppearance, current: unknown): AppearanceChoice[] {
  if (key === "textOpacity") return percentChoices(5, current);
  if (key === "backgroundOpacity") return percentChoices(0, current);
  return SUBTITLE_APPEARANCE_CHOICES[key];
}

export function subtitleChoiceLabel(key: keyof SubtitleAppearance, value: unknown) {
  if (key === "textOpacity" || key === "backgroundOpacity") return `${value}%`;
  return SUBTITLE_APPEARANCE_CHOICES[key].find(choice => typeof value === "string" ? String(choice.value).toLowerCase() === value.toLowerCase() : choice.value === value)?.label ?? String(value);
}
