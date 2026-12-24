import { describe, expect, it } from "vitest";
import { subtitleFormat, subtitleName } from "./PlayerScreen";

describe("a subtitle's name in the player's menu", () => {
  it("is the language, never a bare code for a common one", () => {
    expect(subtitleName({ language: "ar", label: "ar", codec: "subrip" })).toBe("Arabic");
    expect(subtitleName({ language: "aze", codec: "subrip" })).toBe("Azerbaijani");
    expect(subtitleName({ language: "xx", codec: "subrip" })).toBe("XX");
  });
  it("is the track's own title only where the file gives no language", () => {
    expect(subtitleName({ language: "zho", label: "Chinese (Simplified)", codec: "subrip" })).toBe("Chinese");
    expect(subtitleName({ language: "zh-Hans", codec: "subrip" })).toBe("Chinese (Simplified)");
    expect(subtitleName({ language: "eng", label: "Director's commentary", codec: "subrip" })).toBe("English");
    expect(subtitleName({ label: "Signs", codec: "ass" })).toBe("Signs");
    expect(subtitleName({ label: "HDMV PGS subtitle", codec: "hdmv_pgs_subtitle" })).toBe("Unknown language");
  });
  it("names formats as the official apps do", () => {
    expect(["subrip", "hdmv_pgs_subtitle", "dvd_subtitle", "webvtt", "ass", undefined].map(subtitleFormat)).toEqual(["SRT", "PGS", "VobSub", "VTT", "ASS", undefined]);
  });
});
