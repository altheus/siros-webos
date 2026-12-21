/**
 * Android TV's combined Settings controls (#334, `SettingsModes.kt`): one row for two server keys.
 *
 * Next episode is Auto-play / Ask / Off over `playback.next_up_enabled` and `playback.auto_play_next`;
 * Off is offered only where the server has `playback.next_up_enabled`.
 * Theme music is Off / Once / Loop over `ui.theme_music_enabled` and `ui.theme_music_loop`.
 */

export type NextEpisodeMode = "autoplay" | "ask" | "off";
export type ThemeMusicMode = "off" | "once" | "loop";

export function nextEpisodeMode(nextUpEnabled: boolean, autoPlayNext: boolean, offSupported = true): NextEpisodeMode {
  if (!nextUpEnabled && offSupported) return "off";
  return autoPlayNext ? "autoplay" : "ask";
}

/** The writes for a Next episode choice, in order: next_up_enabled first, where the server has it. */
export function nextEpisodeWrites(mode: NextEpisodeMode, offSupported: boolean): Array<[string, boolean]> {
  const writes: Array<[string, boolean]> = [];
  if (offSupported) writes.push(["playback.next_up_enabled", mode !== "off"]);
  writes.push(["playback.auto_play_next", mode === "autoplay"]);
  return writes;
}

export function themeMusicMode(enabled: boolean, loop: boolean): ThemeMusicMode {
  if (!enabled) return "off";
  return loop ? "loop" : "once";
}

/** The writes for a Theme music choice, in order. Loop is written only where the server has it. */
export function themeMusicWrites(mode: ThemeMusicMode, loopSupported: boolean): Array<[string, boolean]> {
  const writes: Array<[string, boolean]> = [["ui.theme_music_enabled", mode !== "off"]];
  if (loopSupported) writes.push(["ui.theme_music_loop", mode === "loop"]);
  return writes;
}

/**
 * Where a press moves an inline pill row, as Android TV's `TvSettingsSegmentedRow`: Left and Right
 * step one option and stop at the ends, OK steps forward and wraps. Left on the first option is
 * `null`, so focus goes back to the category rail.
 */
export function segmentStep(index: number, count: number, key: "left" | "right" | "ok"): number | null {
  if (count <= 0) return null;
  if (key === "ok") return (index + 1) % count;
  if (key === "left") return index > 0 ? index - 1 : null;
  return Math.min(index + 1, count - 1);
}
