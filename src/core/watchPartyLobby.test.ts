import { describe, expect, it } from "vitest";
import type { RoomMember, RoomSnapshot, WatchPartyCapabilities } from "../api/watchParty";
import {
  avatarIndex,
  connectionLabel,
  displayCode,
  inviteUrl,
  lobbyBanner,
  lobbyHero,
  lobbyHint,
  normalizeCode,
  presenceSummary,
  primaryAction,
  seatOrder,
  secondaryAction,
  seatState
} from "./watchPartyLobby";

const member = (extra: Partial<RoomMember> = {}): RoomMember => ({
  userId: "1", profileId: "p", displayName: "Ana", isHost: false, isSelf: false, connected: true,
  lobbyReady: false, isReady: false, isBuffering: false, isSyncing: false, ...extra
});

const room = (extra: Partial<RoomSnapshot> = {}): RoomSnapshot => ({
  roomId: "r", phase: "lobby", playbackState: "idle", selectionMode: "host_pick", selectionRevision: 1,
  code: "ABCD2345", guestControlPolicy: "host_only", guestsCanSeek: false, isPaused: true,
  anchorPositionSeconds: 0, anchorUpdatedAt: "", generation: 1, memberCount: 1, hostConnected: true,
  selfRole: "host", selfCanControlTransport: true, selfCanManageRoom: true, selfCanSeek: true,
  selfIgnoreWait: false, autoAdvance: true, preparationPending: false,
  members: [member({ isHost: true, isSelf: true, displayName: "Me" })], ...extra
});

const caps = { stagedSelection: true, lobbyReady: true } as WatchPartyCapabilities;

describe("join codes", () => {
  it("takes a typed code with spaces, dashes and lower case", () => {
    expect(normalizeCode("abcd-2345")).toBe("ABCD2345");
    expect(normalizeCode(" ab cd 23 45 ")).toBe("ABCD2345");
  });

  it("refuses codes of the wrong length or with letters a code never has", () => {
    expect(normalizeCode("ABCD234")).toBeNull();
    expect(normalizeCode("ABCD2340")).toBeNull();
    expect(normalizeCode("ABCDI345")).toBeNull();
  });

  it("builds the invitation link from the server's address", () => {
    expect(inviteUrl("https://silo.example.com/", "/rooms/join?token=x")).toBe("https://silo.example.com/rooms/join?token=x");
    expect(inviteUrl("https://silo.example.com", "rooms/join?token=x")).toBe("https://silo.example.com/rooms/join?token=x");
    expect(inviteUrl("/__silo", "/rooms/join?token=x")).toBe("");
    expect(inviteUrl("https://silo.example.com", undefined)).toBe("");
  });

  it("splits a code in two for reading", () => {
    expect(displayCode("ABCD2345")).toBe("ABCD 2345");
    expect(displayCode("ABC")).toBe("ABC");
  });
});

describe("the button beside it", () => {
  it("lets a host-pick host change the staged title beside Start", () => {
    const staged = room({ selectedContentId: "c" });
    expect(secondaryAction(staged, primaryAction(staged, caps))).toBe("change-title");
    expect(secondaryAction(room(), primaryAction(room(), caps))).toBeNull();
  });

  it("lets a guest, or anyone beside Start in a vote room, suggest", () => {
    const guest = room({ selfRole: "guest", selfCanManageRoom: false, members: [member({ isSelf: true })] });
    expect(secondaryAction(guest, primaryAction(guest, caps))).toBe("suggest");
    expect(secondaryAction(room({ selectionMode: "vote" }), { kind: "start" })).toBe("suggest");
    expect(secondaryAction(room({ selfRole: "unknown", selfCanManageRoom: false }), { kind: "none" })).toBeNull();
  });
});

describe("the lobby's primary action", () => {
  it("asks the host to choose a title, then to start", () => {
    expect(primaryAction(room(), caps)).toEqual({ kind: "choose-title" });
    expect(primaryAction(room({ selectedContentId: "c" }), caps)).toEqual({ kind: "start" });
  });

  it("never offers Start where the server can't stage", () => {
    expect(primaryAction(room({ selectedContentId: "c" }), { ...caps, stagedSelection: false })).toEqual({ kind: "choose-title" });
  });

  it("gives a guest the ready check-in where the server has it", () => {
    const guest = room({ selfRole: "guest", selfCanManageRoom: false, members: [member({ isSelf: true, lobbyReady: true })] });
    expect(primaryAction(guest, caps)).toEqual({ kind: "ready", isReady: true });
    expect(primaryAction(guest, { ...caps, lobbyReady: false })).toEqual({ kind: "none" });
  });

  it("offers nothing while the next title is being prepared", () => {
    expect(primaryAction(room({ preparationPending: true, selectedContentId: "c" }), caps)).toEqual({ kind: "none" });
  });

  it("goes back to playback while the room plays", () => {
    expect(primaryAction(room({ phase: "playing" }), caps)).toEqual({ kind: "return-to-playback" });
  });
});

describe("the lobby's words", () => {
  it("names who hasn't marked ready, to the host", () => {
    const members = [member({ isHost: true, isSelf: true }), member({ userId: "2", displayName: "Ben" }), member({ userId: "3", displayName: "Cy", lobbyReady: true })];
    expect(lobbyHint(room({ selectedContentId: "c", members }))).toBe("Ben hasn't marked ready. You can still start.");
    expect(lobbyHint(room({ selectedContentId: "c", members: members.map(m => ({ ...m, lobbyReady: true })) }))).toBe("Everyone's ready.");
    expect(lobbyHint(room())).toBeNull();
  });

  it("tells a guest who starts", () => {
    const guest = room({ selfRole: "guest", selfCanManageRoom: false, selectedContentId: "c", members: [member({ isHost: true, displayName: "Ana" }), member({ userId: "2", isSelf: true })] });
    expect(lobbyHint(guest)).toBe("Ana starts the movie when everyone's set.");
    expect(lobbyHero(guest).supporting).toBe("Ana chose this");
  });

  it("asks the host to pick, and a guest to wait", () => {
    expect(lobbyHero(room()).title).toBe("Pick something to watch");
    const guest = room({ selfRole: "guest", selfCanManageRoom: false, members: [member({ isHost: true, displayName: "Ana" })] });
    expect(lobbyHero(guest).title).toBe("Waiting for Ana");
  });

  it("uses the staged title's own name once there is one", () => {
    expect(lobbyHero(room({ selectedContentId: "c" }))).toMatchObject({ eyebrow: "Up next · together", title: null, supporting: "You chose this" });
  });

  it("says when a guest's host is away", () => {
    const guest = room({ selfRole: "guest", selfCanManageRoom: false, hostConnected: false, members: [member({ isHost: true, displayName: "Ana", connected: false })] });
    expect(connectionLabel(guest, true, false)).toEqual({ tone: "warning", text: "Host away" });
    expect(lobbyBanner(guest, false)).toMatch(/^Ana lost connection/);
  });

  it("counts who is here", () => {
    const two = room({ members: [member({ isHost: true, isSelf: true }), member({ userId: "2" })] });
    expect(connectionLabel(two, true, false)).toEqual({ tone: "good", text: "2 here" });
    expect(connectionLabel(room(), true, false).text).toBe("Open");
    expect(connectionLabel(room(), false, true).text).toBe("Reconnecting");
    expect(presenceSummary(two.members, "lobby")).toBe("1 of 2 ready");
    expect(presenceSummary(room().members, "lobby")).toBe("only you so far");
  });
});

describe("seats", () => {
  it("puts the host first, then this viewer, then everyone by name", () => {
    const order = seatOrder([member({ userId: "3", displayName: "zed" }), member({ userId: "2", isSelf: true, displayName: "Me" }), member({ userId: "4", displayName: "Al" }), member({ userId: "1", isHost: true, displayName: "Host" })]);
    expect(order.map(m => m.userId)).toEqual(["1", "2", "4", "3"]);
  });

  it("never asks the host to mark ready", () => {
    expect(seatState(member({ isHost: true }), "lobby")).toBe("ready");
    expect(seatState(member(), "lobby")).toBe("not-ready");
    expect(seatState(member({ connected: false }), "lobby")).toBe("away");
  });

  it("gives a person the same colour as on Apple and Android", () => {
    // djb2 over "userId:profileId" with 64-bit wrapping, |hash| % size, as in Android's shared code.
    let hash = 5381n;
    for (const char of "42:p7") hash = BigInt.asIntN(64, hash * 33n + BigInt(char.charCodeAt(0)));
    const expected = Number((hash < 0n ? -hash : hash) % 6n);
    expect(avatarIndex({ userId: "42", profileId: "p7" }, 6)).toBe(expected);
    expect(avatarIndex({ userId: "42", profileId: "p7" }, 0)).toBe(0);
  });
});
