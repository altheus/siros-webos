import { describe, expect, it } from "vitest";
import { apiError } from "./errors";
import { playbackServerEnd, playbackServerEndNotice } from "./playback";

const problem = (status: number, id: string) =>
  apiError("/playback/s1/progress", status, JSON.stringify({ type: `https://siloserver.org/docs/api/v2/problems/${id}`, title: "x", status, detail: "x", instance: "urn:silo:request:1" }));

describe("playbackServerEnd (#227)", () => {
  it("reads the two ways a server ends a session", () => {
    expect(playbackServerEnd(problem(410, "playback_session_paused_timeout"))).toBe("paused_timeout");
    expect(playbackServerEnd(problem(410, "playback_session_ended"))).toBe("ended");
  });

  it("reads the code where the problem has no type", () => {
    expect(playbackServerEnd(apiError("/playback/s1/replan", 410, JSON.stringify({ code: "playback_session_ended" })))).toBe("ended");
  });

  it("ignores everything else", () => {
    expect(playbackServerEnd(problem(404, "playback_session_ended"))).toBeNull();
    expect(playbackServerEnd(problem(410, "something_else"))).toBeNull();
    expect(playbackServerEnd(apiError("/playback/s1/progress", 410))).toBeNull();
    expect(playbackServerEnd(apiError("/playback/s1/progress", 410, "not json"))).toBeNull();
    expect(playbackServerEnd("410")).toBeNull();
  });

  it("says why, as Android TV does", () => {
    expect(playbackServerEndNotice("paused_timeout")).toBe("Playback stopped because it was paused for too long.");
    expect(playbackServerEndNotice("ended")).toBe("An administrator ended this playback session.");
  });
});
