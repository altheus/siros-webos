import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Session } from "../types";
import type { RoomEvent } from "../api/watchPartySocket";

let onEvent: ((event: RoomEvent) => void) | undefined;
const sent: unknown[] = [];
const closeSocket = vi.fn();
const api = {
  createRoom: vi.fn(),
  joinRoom: vi.fn(),
  stageSelection: vi.fn(),
  closeRoom: vi.fn(),
  getRoom: vi.fn(),
  getWatchPartyCapabilities: vi.fn()
};

vi.mock("../api/watchParty", () => ({
  ...api,
  startPlayback: vi.fn(),
  stopPlayback: vi.fn(),
  updatePolicy: vi.fn()
}));
vi.mock("../api/watchPartySocket", () => ({
  connectRoomSocket: (_session: unknown, _proof: unknown, handler: (event: RoomEvent) => void) => {
    onEvent = handler;
    return { send: (frame: unknown) => { sent.push(frame); return true; }, close: closeSocket };
  }
}));

const party = await import("./watchParty");

const session = { serverUrl: "https://silo.example.com", accessToken: "a", userId: "u", username: "", profileId: "p" } as Session;
const snapshot = (extra: Record<string, unknown> = {}) => ({ roomId: "r1", phase: "lobby", members: [], ...extra });

beforeEach(() => {
  party.leaveParty();
  onEvent = undefined;
  sent.length = 0;
  closeSocket.mockClear();
  Object.values(api).forEach(fn => fn.mockReset());
  api.createRoom.mockResolvedValue({ room: snapshot(), proof: { roomId: "r1", token: "t" } });
  api.joinRoom.mockResolvedValue({ room: snapshot(), proof: { roomId: "r1", token: "t" } });
});

describe("the party store", () => {
  it("hosts a party, stages the title and connects", async () => {
    api.stageSelection.mockResolvedValue(snapshot({ selectedContentId: "c1" }));
    await party.hostParty(session, { contentId: "c1" });
    expect(api.createRoom).toHaveBeenCalledWith(session, "host_pick");
    expect(party.currentParty()?.room.selectedContentId).toBe("c1");
    expect(party.currentParty()?.connection).toBe("connecting");
    onEvent?.({ type: "opened" });
    expect(party.currentParty()?.connection).toBe("open");
  });

  it("follows the socket's snapshots for its own room only", async () => {
    await party.joinParty(session, "ABCD2345");
    onEvent?.({ type: "snapshot", room: snapshot({ selectedContentId: "c2" }) as never });
    onEvent?.({ type: "snapshot", room: snapshot({ roomId: "other", selectedContentId: "c3" }) as never });
    expect(party.currentParty()?.room.selectedContentId).toBe("c2");
  });

  it("ends when the room closes, and says why", async () => {
    const listener = vi.fn();
    const stop = party.subscribeParty(listener);
    await party.joinParty(session, "ABCD2345");
    onEvent?.({ type: "room_closed", reason: "host_left" });
    expect(party.currentParty()).toBeNull();
    expect(party.lastEnded()).toEqual({ roomId: "r1", reason: "ended" });
    expect(closeSocket).toHaveBeenCalled();
    expect(listener).toHaveBeenCalled();
    stop();
  });

  it("says when this profile joined on another device", async () => {
    await party.joinParty(session, "ABCD2345");
    onEvent?.({ type: "connection_replaced" });
    expect(party.lastEnded()?.reason).toBe("replaced");
  });

  it("sends the lobby check-in on the socket", async () => {
    await party.joinParty(session, "ABCD2345");
    expect(party.setLobbyReady(true)).toBe(true);
    expect(sent).toEqual([{ type: "lobby_ready", ready: true }]);
  });

  it("leaves a party that belongs to another profile", async () => {
    await party.joinParty(session, "ABCD2345");
    party.leavePartyUnlessOwnedBy(session);
    expect(party.currentParty()).not.toBeNull();
    party.leavePartyUnlessOwnedBy({ ...session, profileId: "other" });
    expect(party.currentParty()).toBeNull();
  });

  it("keeps the current party when a join fails", async () => {
    await party.joinParty(session, "ABCD2345");
    api.joinRoom.mockRejectedValue(new Error("/watch-together/join: 404 Not Found"));
    await expect(party.joinParty(session, "ZZZZ2345")).rejects.toThrow();
    expect(party.currentParty()?.proof.roomId).toBe("r1");
  });

  it("ends the room for everyone, then leaves", async () => {
    await party.hostParty(session);
    api.closeRoom.mockImplementation(async () => { onEvent?.({ type: "room_closed", reason: "host_left" }); });
    await party.endParty();
    expect(api.closeRoom).toHaveBeenCalled();
    expect(party.currentParty()).toBeNull();
    // The host ended it: the hub has nothing to explain.
    expect(party.lastEnded()).toBeNull();
  });

  it("keeps the last capability answer when a read fails", async () => {
    api.getWatchPartyCapabilities.mockResolvedValueOnce({ state: "available" });
    await party.partyCapabilities(session, true);
    api.getWatchPartyCapabilities.mockRejectedValueOnce(new Error("offline"));
    await expect(party.partyCapabilities(session, true)).resolves.toEqual({ state: "available" });
  });
});
