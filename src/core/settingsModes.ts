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

/** The pill OK moves an inline pill row to: one forward, wrapping (Android TV's `TvSettingsSegmentedRow`). */
export function nextSegment(index: number, count: number): number {
  return count > 0 ? (index + 1) % count : 0;
}
