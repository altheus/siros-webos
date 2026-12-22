import { describe, expect, it } from "vitest";
import type { Quality } from "../api/playback";
import type { RoomMember, RoomSnapshot } from "../api/watchParty";
import { FROZEN_AFTER_MS, leftBehind, lowerQualityOfferText, lowerQualityOption, nameList, partyExitFor, partyStatusLines, ProgressWatch, REBUFFER_SECONDS, RebufferWatch, waitingFor } from "./playerWatchParty";

const member = (name: string, overrides: Partial<RoomMember> = {}): RoomMember => ({
  userId: name, profileId: "p", displayName: name, isHost: false, isSelf: false, connected: true,
  lobbyReady: false, isReady: false, isBuffering: false, isSyncing: false, ...overrides
});

function room(overrides: Partial<RoomSnapshot> = {}): RoomSnapshot {
  return {
    roomId: "r1", phase: "playing", playbackState: "playing", selectionMode: "host_pick", selectionRevision: 2,
    selectedContentId: "m1", selectedFileId: "7", code: "ABCD2345", guestControlPolicy: "host_only", guestsCanSeek: false,
    isPaused: false, anchorPositionSeconds: 0, anchorUpdatedAt: "", generation: 1, memberCount: 2, hostConnected: true,
    selfRole: "guest", selfCanControlTransport: false, selfCanManageRoom: false, selfCanSeek: false, selfIgnoreWait: false,
    autoAdvance: true, preparationPending: false, members: [member("Me", { isSelf: true }), member("Ann", { isHost: true })],
    ...overrides
  };
}

describe("nameList", () => {
  it("joins names as Android does", () => {
    expect(nameList(["Ann"])).toBe("Ann");
    expect(nameList(["Ann", "Bo"])).toBe("Ann and Bo");
    expect(nameList(["Ann", "Bo", "Cy"])).toBe("Ann, Bo, and Cy");
    expect(nameList(["Ann", "Bo", "Cy", "Di"])).toBe("Ann, Bo, and 2 others");
  });
});

describe("waitingFor", () => {
  it("names the other members still syncing while the room waits", () => {
    expect(waitingFor(room())).toBeNull();
    const waiting = room({ playbackState: "waiting", members: [member("Me", { isSelf: true, isSyncing: true }), member("Ann", { isSyncing: true }), member("Bo")] });
    expect(waitingFor(waiting)).toEqual(["Ann"]);
  });
});

describe("leftBehind", () => {
  it("names members the room stopped waiting for", () => {
    const before = room({ playbackState: "waiting", members: [member("Me", { isSelf: true }), member("Ann", { isSyncing: true }), member("Bo", { isSyncing: true })] });
    const after = room({ members: [member("Me", { isSelf: true }), member("Ann", { isReady: true }), member("Bo")] });
    expect(leftBehind(before, after)).toEqual(["Bo"]);
    expect(leftBehind(before, room({ selectionRevision: 3 }))).toEqual([]);
  });
});

describe("partyStatusLines", () => {
  it("says who the room waits for, and when the host is away", () => {
    const waiting = room({ playbackState: "waiting", hostConnected: false, members: [member("Me", { isSelf: true }), member("Ann", { isSyncing: true })] });
    expect(partyStatusLines(waiting, true, false, []).map(line => line.title)).toEqual(["The host disconnected", "Syncing playback · Waiting for Ann"]);
    expect(partyStatusLines(room(), false, true, ["Bo"]).map(line => line.title)).toEqual(["Reconnecting to the party…", "Catching up to the party", "Continuing without Bo"]);
  });
});

describe("partyExitFor", () => {
  const playback = { roomId: "r1", revision: 2, fileId: 7 };
  it("stays while the room plays this selection", () => {
    expect(partyExitFor(playback, room())).toBeNull();
  });
  it("leaves for the lobby, an ended party or another selection", () => {
    expect(partyExitFor(playback, room({ phase: "lobby" }))).toEqual({ kind: "lobby" });
    expect(partyExitFor(playback, room({ phase: "ended" }))).toEqual({ kind: "ended" });
    expect(partyExitFor(playback, null)).toEqual({ kind: "ended" });
    expect(partyExitFor(playback, room({ selectionRevision: 3 }))?.kind).toBe("selection");
    expect(partyExitFor(playback, room({ selectedFileId: "8" }))?.kind).toBe("selection");
  });
});

describe("ProgressWatch", () => {
  it("calls a playing video frozen once its position stands still past the limit", () => {
    const watch = new ProgressWatch();
    expect(watch.frozen(10, true, 0)).toBe(false);
    expect(watch.frozen(10, true, FROZEN_AFTER_MS)).toBe(false);
    expect(watch.frozen(10, true, FROZEN_AFTER_MS + 1)).toBe(true);
    expect(watch.frozen(10.2, true, FROZEN_AFTER_MS + 250)).toBe(false);
  });

  it("counts only forward progress, not a standing player's jitter", () => {
    const watch = new ProgressWatch();
    watch.frozen(38.9, true, 0);
    expect(watch.frozen(38.23, true, 300)).toBe(false);
    expect(watch.frozen(38.18, true, 600)).toBe(true);
    expect(watch.frozen(38.95, true, 900)).toBe(true);
    expect(watch.frozen(39.1, true, 1200)).toBe(false);
  });

  it("starts the wait again when a paused video is asked to play", () => {
    const watch = new ProgressWatch();
    watch.frozen(10, false, 0);
    expect(watch.frozen(10, false, 5000)).toBe(false);
    expect(watch.frozen(10, true, 5200)).toBe(false);
    expect(watch.frozen(10, true, 5200 + FROZEN_AFTER_MS + 1)).toBe(true);
  });
});

describe("RebufferWatch", () => {
  const sample = (overrides: Partial<Parameters<RebufferWatch["filling"]>[0]> = {}) =>
    ({ stalled: false, playing: true, position: 100, aheadSeconds: 1, remainingSeconds: 3000, ...overrides });

  it("keeps a stalled player buffering through the room's pause until enough is there", () => {
    const watch = new RebufferWatch();
    expect(watch.filling(sample({ stalled: true }))).toBe(true);
    expect(watch.filling(sample({ playing: false }))).toBe(true);
    expect(watch.filling(sample({ playing: false, aheadSeconds: REBUFFER_SECONDS - 0.1 }))).toBe(true);
    expect(watch.filling(sample({ playing: false, aheadSeconds: REBUFFER_SECONDS }))).toBe(false);
  });

  it("leaves a player that never stalled alone, however little it has", () => {
    const watch = new RebufferWatch();
    expect(watch.filling(sample())).toBe(false);
    expect(watch.filling(sample({ playing: false }))).toBe(false);
  });

  it("does not hold a player that stands still after a seek with plenty buffered", () => {
    expect(new RebufferWatch().filling(sample({ stalled: true, aheadSeconds: 20 }))).toBe(false);
  });

  it("needs only what is left near the end", () => {
    const watch = new RebufferWatch();
    expect(watch.filling(sample({ stalled: true, remainingSeconds: 3 }))).toBe(true);
    expect(watch.filling(sample({ playing: false, aheadSeconds: 2.6, remainingSeconds: 3 }))).toBe(false);
  });

  it("ends once the player really plays on, or is moved elsewhere", () => {
    const watch = new RebufferWatch();
    watch.filling(sample({ stalled: true }));
    expect(watch.filling(sample({ position: 100.2 }))).toBe(true);
    expect(watch.filling(sample({ position: 100.6 }))).toBe(false);
    watch.filling(sample({ stalled: true }));
    expect(watch.filling(sample({ playing: false, position: 50 }))).toBe(false);
  });
});

describe("lowerQualityOption", () => {
  const rung = (label: string, height?: number, preserves = false): Quality => ({ label, height, preserves_source: preserves });
  const ladder = [rung("Original", 2160, true), rung("1080p"), rung("720p", 720), rung("480p")];

  it("offers the next rung below the picked one", () => {
    expect(lowerQualityOption(ladder, "1080p")?.label).toBe("720p");
    expect(lowerQualityOption(ladder, "Original")?.label).toBe("1080p");
  });

  it("reads Auto's rung from the file's resolution", () => {
    expect(lowerQualityOption(ladder, "auto", "1080p")?.label).toBe("720p");
    expect(lowerQualityOption(ladder, "auto", "4K")?.label).toBe("1080p");
  });

  it("reads a picked Resolution that no rung's label matches exactly", () => {
    const named = [rung("1080p-high", 1080), rung("720p-high", 720), rung("480p-medium", 480)];
    expect(lowerQualityOption(named, "720p", "4K")?.label).toBe("480p-medium");
  });

  it("offers the top rung when nothing says what plays, and nothing below the bottom", () => {
    expect(lowerQualityOption(ladder, "auto")?.label).toBe("Original");
    expect(lowerQualityOption(ladder, "480p")).toBeNull();
    expect(lowerQualityOption([], "auto", "1080p")).toBeNull();
  });

  it("says Android's line", () => {
    expect(lowerQualityOfferText("720p")).toBe("Keeps buffering? Press OK to switch to 720p.");
  });
});
