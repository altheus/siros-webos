import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Session } from "../types";
import { apiError } from "./errors";

let ticketResult: () => Promise<unknown>;
const getRoomMock = vi.fn();

vi.mock("./watchParty", async (importOriginal) => {
  const real = await importOriginal<typeof import("./watchParty")>();
  return {
    ...real,
    mintRoomTicket: () => ticketResult(),
    getRoom: (...args: unknown[]) => getRoomMock(...args),
    roomSocketUrl: () => "wss://silo.example.com/api/v2/watch-together/rooms/r1/ws"
  };
});
vi.mock("./silo", () => ({ requestV2: vi.fn(), catalogCard: vi.fn(), roomSocketUrl: vi.fn() }));
vi.mock("./playback", () => ({ randomUuid: () => "id" }));

const { connectRoomSocket, decodeRoomFrame } = await import("./watchPartySocket");

class FakeSocket {
  static all: FakeSocket[] = [];
  protocol = "silo.room.v2";
  readyState = 0;
  sent: string[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(public url: string, public protocols: string[]) { FakeSocket.all.push(this); }
  open() { this.readyState = 1; this.onopen?.(); }
  receive(frame: unknown) { this.onmessage?.({ data: JSON.stringify(frame) }); }
  send(data: string) { this.sent.push(data); }
  close() { if (this.readyState === 3) return; this.readyState = 3; this.onclose?.(); }
}

const session = { serverUrl: "https://silo.example.com", accessToken: "a", userId: "u", username: "", profileId: "p" } as Session;
const proof = { roomId: "r1", token: "proof" };
const flush = async () => { for (let i = 0; i < 6; i += 1) await Promise.resolve(); };
const ticket = (extra: Record<string, unknown> = {}) => async () => ({ ticket: "tk", expiresIn: 30, maxConnectionSeconds: 300, protocol: "silo.room.v2", ...extra });

const snapshotFrame = { type: "snapshot", room: { room_id: "r1", phase: "lobby", playback_state: "idle", members: [] } };

beforeEach(() => {
  vi.useFakeTimers();
  FakeSocket.all = [];
  ticketResult = ticket();
  getRoomMock.mockReset();
  vi.stubGlobal("WebSocket", FakeSocket);
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("decodeRoomFrame", () => {
  it("reads a snapshot", () => {
    const event = decodeRoomFrame(JSON.stringify(snapshotFrame));
    expect(event).toMatchObject({ type: "snapshot", room: { roomId: "r1", phase: "lobby" } });
  });

  it("reads a transport command and refuses one it can't apply", () => {
    const command = { command_id: "c1", session_id: "s", selection_revision: 2, action: "seek", position_seconds: 120.5, execute_at: "2026-12-21T10:00:01.000Z", issued_at: "2026-12-21T10:00:00.500Z", playback_state: "playing" };
    expect(decodeRoomFrame(JSON.stringify({ type: "transport_command", command }))).toEqual({
      type: "transport_command",
      command: { commandId: "c1", sessionId: "s", selectionRevision: 2, action: "seek", positionSeconds: 120.5, executeAt: "2026-12-21T10:00:01.000Z", issuedAt: "2026-12-21T10:00:00.500Z", playbackState: "playing" }
    });
    for (const broken of [{ ...command, action: "rewind" }, { ...command, playback_state: "x" }, { ...command, execute_at: "soon" }, { ...command, command_id: "" }]) {
      expect(decodeRoomFrame(JSON.stringify({ type: "transport_command", command: broken }))).toEqual({ type: "malformed", frameType: "transport_command" });
    }
  });

  it("marks a snapshot without a room as malformed", () => {
    expect(decodeRoomFrame(JSON.stringify({ type: "snapshot" }))).toEqual({ type: "malformed", frameType: "snapshot" });
  });

  it("reads suggestions, terminal frames, pong and error", () => {
    expect(decodeRoomFrame(JSON.stringify({ type: "suggestions_update", suggestions: [{ id: "s1", content_id: "c1", title: "A" }] })))
      .toMatchObject({ type: "suggestions", suggestions: [{ id: "s1" }] });
    expect(decodeRoomFrame(JSON.stringify({ type: "room_closed", reason: "host_left" }))).toEqual({ type: "room_closed", reason: "host_left" });
    expect(decodeRoomFrame(JSON.stringify({ type: "connection_replaced", reason: "elsewhere" }))).toEqual({ type: "connection_replaced", reason: "elsewhere" });
    expect(decodeRoomFrame(JSON.stringify({ type: "pong", client_sent_at: "a", server_received_at: "b", server_sent_at: "c" }), 99))
      .toEqual({ type: "pong", clientSentAt: "a", serverReceivedAt: "b", serverSentAt: "c", receivedAtMs: 99 });
    expect(decodeRoomFrame(JSON.stringify({ type: "error", code: "bad_request", message: "no" }))).toEqual({ type: "error", code: "bad_request", message: "no" });
  });

  it("ignores what isn't a known frame", () => {
    expect(decodeRoomFrame("not json")).toBeNull();
    expect(decodeRoomFrame("[1]")).toBeNull();
    expect(decodeRoomFrame(JSON.stringify({ type: "something_new" }))).toBeNull();
    expect(decodeRoomFrame(JSON.stringify({ type: "party_result", request_id: "r", action: "a", ok: "yes" }))).toBeNull();
  });
});

describe("the room socket", () => {
  it("offers the protocol and the ticket, in that order, with no query string", async () => {
    const conn = connectRoomSocket(session, proof, () => {});
    await flush();
    const ws = FakeSocket.all[0];
    expect(ws.url).not.toContain("?");
    expect(ws.protocols).toEqual(["silo.room.v2", "silo.ticket.tk"]);
    conn.close();
  });

  it("passes frames on and sends only while open", async () => {
    const events: unknown[] = [];
    const conn = connectRoomSocket(session, proof, (e) => events.push(e));
    await flush();
    expect(conn.send({ type: "lobby_ready", ready: true })).toBe(false);
    const ws = FakeSocket.all[0];
    ws.open();
    ws.receive(snapshotFrame);
    expect(conn.send({ type: "lobby_ready", ready: true })).toBe(true);
    expect(ws.sent).toEqual([JSON.stringify({ type: "lobby_ready", ready: true })]);
    expect(events.map((e) => (e as { type: string }).type)).toEqual(["opened", "snapshot"]);
    conn.close();
  });

  it("tells the server its party features after each connect", async () => {
    const conn = connectRoomSocket(session, proof, () => {}, { partyFeatures: { preparation: false } });
    await flush();
    FakeSocket.all[0].open();
    expect(FakeSocket.all[0].sent).toEqual([JSON.stringify({ type: "party_features", preparation: false })]);
    conn.close();
  });

  it("reconnects with a new ticket after a drop", async () => {
    const events: string[] = [];
    let mints = 0;
    ticketResult = async () => { mints += 1; return ticket()(); };
    const conn = connectRoomSocket(session, proof, (e) => events.push(e.type));
    await flush();
    FakeSocket.all[0].open();
    FakeSocket.all[0].close();
    expect(events).toEqual(["opened", "disconnected"]);
    vi.advanceTimersByTime(1_000);
    await flush();
    expect(FakeSocket.all).toHaveLength(2);
    expect(mints).toBe(2);
    conn.close();
  });

  it("renews the connection at max_connection_seconds without waiting", async () => {
    ticketResult = ticket({ maxConnectionSeconds: 300 });
    const conn = connectRoomSocket(session, proof, () => {});
    await flush();
    FakeSocket.all[0].open();
    vi.advanceTimersByTime(300_000);
    await flush();
    expect(FakeSocket.all).toHaveLength(2);
    conn.close();
  });

  it("stops for good on room_closed", async () => {
    const events: unknown[] = [];
    const conn = connectRoomSocket(session, proof, (e) => events.push(e));
    await flush();
    FakeSocket.all[0].open();
    FakeSocket.all[0].receive({ type: "room_closed", reason: "host_left" });
    vi.advanceTimersByTime(60_000);
    await flush();
    expect(FakeSocket.all).toHaveLength(1);
    expect(events).toEqual([{ type: "opened" }, { type: "room_closed", reason: "host_left" }]);
    conn.close();
  });

  it("stops for good on connection_replaced", async () => {
    const events: string[] = [];
    const conn = connectRoomSocket(session, proof, (e) => events.push(e.type));
    await flush();
    FakeSocket.all[0].open();
    FakeSocket.all[0].receive({ type: "connection_replaced", reason: "This profile joined the Watch Party on another device." });
    vi.advanceTimersByTime(60_000);
    await flush();
    expect(FakeSocket.all).toHaveLength(1);
    expect(events).toEqual(["opened", "connection_replaced"]);
    conn.close();
  });

  it("stops even when the handler throws on a terminal frame", async () => {
    const conn = connectRoomSocket(session, proof, (e) => { if (e.type === "room_closed") throw new Error("handler failed"); });
    await flush();
    FakeSocket.all[0].open();
    expect(() => FakeSocket.all[0].receive({ type: "room_closed", reason: "host_left" })).toThrow();
    FakeSocket.all[0].close(); // the server closes it after room_closed
    vi.advanceTimersByTime(60_000);
    await flush();
    expect(FakeSocket.all).toHaveLength(1);
    conn.close();
  });

  it("stops when the ticket is refused for good, and retries other failures", async () => {
    ticketResult = async () => { throw apiError("/watch-together/rooms/r1/ws-ticket", 503); };
    const events: unknown[] = [];
    const conn = connectRoomSocket(session, proof, (e) => events.push(e));
    await flush();
    ticketResult = async () => { throw apiError("/watch-together/rooms/r1/ws-ticket", 409); };
    vi.advanceTimersByTime(1_000);
    await flush();
    expect(events).toEqual([{ type: "refused", status: 409 }]);
    vi.advanceTimersByTime(60_000);
    await flush();
    expect(FakeSocket.all).toHaveLength(0);
    conn.close();
  });

  it("renews the room proof when the ticket has no time left", async () => {
    ticketResult = ticket({ expiresIn: 0 });
    getRoomMock.mockResolvedValue({ roomId: "r1" });
    const events: string[] = [];
    const conn = connectRoomSocket(session, proof, (e) => events.push(e.type));
    await flush();
    expect(getRoomMock).toHaveBeenCalledTimes(1);
    expect(events).toEqual(["snapshot"]);
    expect(FakeSocket.all).toHaveLength(0);
    conn.close();
  });

  it("refuses a socket that isn't silo.room.v2", async () => {
    const events: string[] = [];
    const conn = connectRoomSocket(session, proof, (e) => events.push(e.type));
    await flush();
    FakeSocket.all[0].protocol = "";
    FakeSocket.all[0].open();
    expect(events).toEqual(["refused"]);
    conn.close();
  });

  it("says nothing after close", async () => {
    const events: string[] = [];
    const conn = connectRoomSocket(session, proof, (e) => events.push(e.type));
    await flush();
    FakeSocket.all[0].open();
    conn.close();
    FakeSocket.all[0].receive(snapshotFrame);
    vi.advanceTimersByTime(60_000);
    await flush();
    expect(events).toEqual(["opened"]);
    expect(FakeSocket.all).toHaveLength(1);
  });
});
