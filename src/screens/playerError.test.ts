import { describe, expect, it } from "vitest";
import { ApiError, NetworkError, PlainError } from "../api/errors";
import { PlaybackRefused } from "../api/playback";
import { playerErrorCode, playerErrorText } from "./playerError";

const unavailable = new ApiError({ path: "/playback/start", status: 503, code: "dependency_unavailable", detail: "No database at /srv/db" });

describe("playerErrorText", () => {
  it("says what failed and the request's plain reason", () => {
    expect(playerErrorText("play", unavailable)).toBe("Playback failed. The server is having trouble. Try again in a moment.");
    expect(playerErrorText("seek", unavailable)).toBe("Couldn't seek. The server is having trouble. Try again in a moment.");
    expect(playerErrorText("change", new NetworkError())).toMatch(/^Couldn't change playback\. Can't reach the server/);
  });

  it("never shows the text of an error that wasn't written for viewers", () => {
    expect(playerErrorText("play", new TypeError("x is undefined"))).toBe("Playback failed. Please try again.");
    expect(playerErrorText("decode")).toBe("This TV couldn't play this file.");
  });

  it("shows Silo's own sentence for a refusal, never its reason code", () => {
    expect(playerErrorText("play", new PlaybackRefused("Playback settings are temporarily unavailable.", "transcode_start_failed"))).toBe("Playback settings are temporarily unavailable.");
    expect(playerErrorText("play", new PlaybackRefused("transcode_start_failed", "transcode_start_failed"))).toBe("Playback failed. Please try again.");
    expect(playerErrorText("play", new PlaybackRefused("", "source_unavailable"))).toBe("Playback failed. Please try again.");
  });

  it("shows Hopper's own words alone", () => {
    expect(playerErrorText("play", new PlainError("There's no file to play for this title."))).toBe("There's no file to play for this title.");
  });
});

describe("playerErrorCode", () => {
  it("keeps only the status and the codes", () => {
    expect(playerErrorCode(unavailable)).toBe("HTTP 503 dependency_unavailable");
    expect(playerErrorCode(new ApiError({ path: "/playback/start", status: 502 }))).toBe("HTTP 502");
    expect(playerErrorCode(new PlaybackRefused("The file is missing.", "source_unavailable"))).toBe("refused (source_unavailable)");
    expect(playerErrorCode(new NetworkError())).toBe("no answer");
    expect(playerErrorCode(new TypeError("A Film"))).toBe("TypeError");
  });
});
