import { describe, expect, it } from "vitest";
import { nextEpisodeMode, nextEpisodeWrites, nextSegment, themeMusicMode, themeMusicWrites } from "./settingsModes";

describe("Next episode", () => {
  it("reads the two keys as Android does", () => {
    expect(nextEpisodeMode(false, true)).toBe("off");
    expect(nextEpisodeMode(true, true)).toBe("autoplay");
    expect(nextEpisodeMode(true, false)).toBe("ask");
  });

  it("shows Ask for Off on a server without next_up_enabled", () => {
    expect(nextEpisodeMode(false, false, false)).toBe("ask");
    expect(nextEpisodeMode(false, true, false)).toBe("autoplay");
  });

  it("writes next_up_enabled first, and only where the server has it", () => {
    expect(nextEpisodeWrites("off", true)).toEqual([["playback.next_up_enabled", false], ["playback.auto_play_next", false]]);
    expect(nextEpisodeWrites("autoplay", true)).toEqual([["playback.next_up_enabled", true], ["playback.auto_play_next", true]]);
    expect(nextEpisodeWrites("ask", false)).toEqual([["playback.auto_play_next", false]]);
  });
});

describe("Theme music", () => {
  it("reads the two keys", () => {
    expect(themeMusicMode(false, true)).toBe("off");
    expect(themeMusicMode(true, false)).toBe("once");
    expect(themeMusicMode(true, true)).toBe("loop");
  });

  it("writes loop only where the server has it", () => {
    expect(themeMusicWrites("loop", true)).toEqual([["ui.theme_music_enabled", true], ["ui.theme_music_loop", true]]);
    expect(themeMusicWrites("once", false)).toEqual([["ui.theme_music_enabled", true]]);
  });
});

describe("nextSegment", () => {
  it("steps forward and wraps", () => {
    expect(nextSegment(0, 3)).toBe(1);
    expect(nextSegment(2, 3)).toBe(0);
    expect(nextSegment(0, 0)).toBe(0);
  });
});
