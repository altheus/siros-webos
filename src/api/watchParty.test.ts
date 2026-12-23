import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Session } from "../types";
import { apiError, authExpired, NetworkError } from "./errors";

const calls: Array<{ path: string; init: RequestInit }> = [];
let answer: unknown;
let failWith: Error | undefined;

vi.mock("./silo", () => ({
  requestV2: async (_session: unknown, path: string, init: RequestInit = {}) => {
    calls.push({ path, init });
    if (failWith) throw failWith;
    return typeof answer === "function" ? await (answer as (p: string) => unknown)(path) : answer;
  },
  catalogCard: (raw: Record<string, unknown>) => ({ Id: raw.id ? String(raw.id) : "", Name: String(raw.title ?? "") }),
  roomSocketUrl: () => "wss://silo.example.com/ws"
}));
vi.mock("./playback", () => ({ randomUuid: () => "00000000-0000-4000-8000-000000000001" }));

const wp = await import("./watchParty");

const session = { serverUrl: "https://silo.example.com", accessToken: "a", userId: "u", username: "", profileId: "p" } as Session;

const room = (extra: Record<string, unknown> = {}) => ({
  room_id: "r1",
  phase: "lobby",
  playback_state: "idle",
  selection_mode: "host_pick",
  selection_revision: 3,
  code: "ABC123",
  guest_control_policy: "host_only",
  is_paused: true,
  anchor_position_seconds: 0,
  anchor_updated_at: "2026-12-21T10:00:00.000Z",
  generation: 7,
  member_count: 1,
  host_connected: true,
  self_role: "host",
  self_can_control_transport: true,
  self_can_manage_room: true,
  self_ignore_wait: false,
  self_can_seek: true,
  guests_can_seek: false,
  auto_advance: true,
  members: [{ user_id: "1", profile_id: "p", display_name: "Me", is_host: true, is_self: true, connected: true, lobby_ready: false }],
  ...extra
});

beforeEach(() => { calls.length = 0; answer = undefined; failWith = undefined; });
afterEach(() => vi.restoreAllMocks());

describe("Watch Party capabilities", () => {
  it("is usable only when available, allowed and on silo.room.v2", () => {
    const caps = wp.parseCapabilities({ state: "available", allowed: true, socket_protocol: "silo.room.v2", staged_selection: true, max_member_state_ids: 200 });
    expect(wp.watchPartyUsable(caps)).toBe(true);
    expect(caps.stagedSelection).toBe(true);
    expect(caps.maxMemberStateIds).toBe(200);
    expect(wp.watchPartyUsable({ ...caps, state: "not_configured" })).toBe(false);
    expect(wp.watchPartyUsable({ ...caps, allowed: false })).toBe(false);
    expect(wp.watchPartyUsable({ ...caps, socketProtocol: "" })).toBe(false);
    expect(wp.watchPartyUsable(undefined)).toBe(false);
  });

  it("reads a missing document as unsupported", () => {
    const caps = wp.parseCapabilities(null);
    expect(caps.state).toBe("unsupported");
    expect(caps.lobbyReady).toBe(false);
  });
});

describe("the room snapshot", () => {
  it("reads the contract's fields", () => {
    const snap = wp.parseRoomSnapshot(room({ selected_content_id: "c9", selected_file_id: "42", up_next: { transition_id: "t", starts_at: "2026-12-21T10:01:00Z", ready_count: 1, participant_count: 2 } }))!;
    expect(snap.roomId).toBe("r1");
    expect(snap.phase).toBe("lobby");
    expect(snap.selectedFileId).toBe("42");
    expect(snap.upNext).toEqual({ transitionId: "t", startsAt: "2026-12-21T10:01:00Z", readyCount: 1, participantCount: 2 });
    expect(snap.members[0]).toMatchObject({ userId: "1", isHost: true, isSelf: true });
  });

  it("takes the socket's numeric ids and unknown values", () => {
    const snap = wp.parseRoomSnapshot(room({ phase: "intermission", playback_state: "rewinding", selected_file_id: 42, members: [{ user_id: 5, profile_id: "q", display_name: "Guest" }] }))!;
    expect(snap.phase).toBe("unknown");
    expect(snap.playbackState).toBe("unknown");
    expect(snap.selectedFileId).toBe("42");
    expect(snap.members[0].userId).toBe("5");
  });

  it("falls back to transport control when the server leaves out self_can_seek", () => {
    const { self_can_seek: _drop, ...older } = room();
    expect(wp.parseRoomSnapshot(older)!.selfCanSeek).toBe(true);
    expect(wp.parseRoomSnapshot({ ...older, self_can_control_transport: false })!.selfCanSeek).toBe(false);
  });

  it("refuses a snapshot without a room id", () => {
    expect(wp.parseRoomSnapshot({ phase: "lobby" })).toBeNull();
    expect(wp.parseRoomSnapshot("nope")).toBeNull();
  });
});

describe("room calls", () => {
  it("creates a room with the caller's own id and keeps its proof", async () => {
    answer = { room: room({ room_id: "00000000-0000-4000-8000-000000000001" }), room_access_token: "proof-1" };
    const entry = await wp.createRoom(session, "vote");
    expect(calls[0].path).toBe("/watch-together/rooms");
    expect(JSON.parse(String(calls[0].init.body))).toEqual({ room_id: "00000000-0000-4000-8000-000000000001", selection_mode: "vote" });
    expect(entry.proof).toEqual({ roomId: "00000000-0000-4000-8000-000000000001", token: "proof-1" });
  });

  it("joins by a code typed with spaces and dashes", async () => {
    answer = { room: room(), room_access_token: "proof" };
    await wp.joinRoom(session, { code: " abc-12 3" });
    expect(JSON.parse(String(calls[0].init.body))).toEqual({ code: "ABC123" });
  });

  it("joins by an invite token", async () => {
    answer = { room: room(), room_access_token: "proof" };
    await wp.joinRoom(session, { joinToken: "jt" });
    expect(JSON.parse(String(calls[0].init.body))).toEqual({ join_token: "jt" });
  });

  it("sends the proof and keeps the renewed one", async () => {
    const proof = { roomId: "r1", token: "old" };
    answer = { room: room(), room_access_token: "new" };
    await wp.getRoom(session, proof);
    expect(calls[0].path).toBe("/watch-together/rooms/r1");
    expect((calls[0].init.headers as Record<string, string>)["X-Room-Token"]).toBe("old");
    expect(proof.token).toBe("new");
  });

  it("keeps the newest request's proof when answers arrive out of order", async () => {
    const proof = { roomId: "r1", token: "old" };
    const releases: Array<() => void> = [];
    answer = (path: string) => new Promise((resolve) => {
      const token = path.endsWith("/policy") ? "from-first" : "from-second";
      releases.push(() => resolve({ room: room(), room_access_token: token }));
    });
    const first = wp.updatePolicy(session, proof, "host_only");
    const second = wp.getRoom(session, proof);
    await Promise.resolve();
    releases[1]();
    await second;
    releases[0]();
    await first;
    expect(proof.token).toBe("from-second");
  });

  it("refuses an answer for another room and keeps the old proof", async () => {
    const proof = { roomId: "r1", token: "old" };
    answer = { room: room({ room_id: "r2" }), room_access_token: "new" };
    await expect(wp.getRoom(session, proof)).rejects.toThrow(/another room/);
    expect(proof.token).toBe("old");
  });

  it("refuses an answer with no proof", async () => {
    answer = { room: room() };
    await expect(wp.getRoom(session, { roomId: "r1", token: "t" })).rejects.toThrow(/no room proof/);
  });

  it("stages a selection with only the ids it has", async () => {
    answer = { room: room(), room_access_token: "t" };
    await wp.stageSelection(session, { roomId: "r1", token: "t" }, { contentId: "c1", libraryId: "9" });
    expect(calls[0].path).toBe("/watch-together/rooms/r1/staged-selection");
    expect(calls[0].init.method).toBe("PUT");
    expect(JSON.parse(String(calls[0].init.body))).toEqual({ content_id: "c1", library_id: "9" });
  });

  it("leaves guests_can_seek out unless given", async () => {
    answer = { room: room(), room_access_token: "t" };
    await wp.updatePolicy(session, { roomId: "r1", token: "t" }, "guest_play_pause");
    await wp.updatePolicy(session, { roomId: "r1", token: "t" }, "guest_play_pause", true);
    expect(JSON.parse(String(calls[0].init.body))).toEqual({ guest_control_policy: "guest_play_pause" });
    expect(JSON.parse(String(calls[1].init.body))).toEqual({ guest_control_policy: "guest_play_pause", guests_can_seek: true });
  });

  it("closes the room with a DELETE", async () => {
    await wp.closeRoom(session, { roomId: "r1", token: "t" });
    expect(calls[0]).toMatchObject({ path: "/watch-together/rooms/r1", init: { method: "DELETE" } });
  });
});

describe("suggestions", () => {
  it("follows the cursor and drops rows it can't read", async () => {
    answer = (path: string) => path.includes("cursor=")
      ? { items: [{ id: "s2", content_id: "c2", content_type: "episode", title: "B", vote_count: 2 }], page: { has_more: false } }
      : { items: [{ id: "s1", content_id: "c1", content_type: "movie", title: "A", voted_by_me: true }, { title: "no id" }], page: { has_more: true, next_cursor: "n" } };
    const list = await wp.listSuggestions(session, { roomId: "r1", token: "t" });
    expect(list.map((s) => s.id)).toEqual(["s1", "s2"]);
    expect(list[0].votedByMe).toBe(true);
    expect(list[1].contentType).toBe("episode");
    expect(calls).toHaveLength(2);
  });

  it("votes with POST and takes it back with DELETE", async () => {
    await wp.setVote(session, { roomId: "r1", token: "t" }, "s1", true);
    await wp.setVote(session, { roomId: "r1", token: "t" }, "s1", false);
    expect(calls.map((c) => [c.path, c.init.method])).toEqual([
      ["/watch-together/rooms/r1/suggestions/s1/vote", "POST"],
      ["/watch-together/rooms/r1/suggestions/s1/vote", "DELETE"]
    ]);
  });

  it("creates a suggestion under the draft's own id", async () => {
    answer = { suggestion_id: "00000000-0000-4000-8000-000000000001" };
    const draft = wp.newSuggestionDraft({ contentId: "c1", contentType: "movie", title: "A" });
    await wp.createSuggestion(session, { roomId: "r1", token: "t" }, draft);
    expect(JSON.parse(String(calls[0].init.body))).toEqual({ suggestion_id: draft.suggestionId, content_id: "c1", content_type: "movie", title: "A" });
  });
});

describe("member state and the picker", () => {
  it("asks in batches of the server's limit, each id once", async () => {
    answer = { members: [], items: [] };
    const ids = Array.from({ length: 250 }, (_, i) => `c${i}`);
    await wp.getMemberStates(session, { roomId: "r1", token: "t" }, [...ids, "c0", ""]);
    expect(calls).toHaveLength(2);
    expect(JSON.parse(String(calls[0].init.body)).content_ids).toHaveLength(200);
    expect(JSON.parse(String(calls[1].init.body)).content_ids).toHaveLength(50);
  });

  it("reads each member's state by title", () => {
    const states = wp.parseMemberStates({
      members: [],
      items: [{ content_id: "c1", members: [{ user_id: 1, profile_id: "p", state: "in_progress", position_seconds: 60, duration_seconds: 600, on_watchlist: true }] }]
    });
    expect(states.items.get("c1")).toEqual([{ userId: "1", profileId: "p", state: "in_progress", positionSeconds: 60, durationSeconds: 600, onWatchlist: true }]);
  });

  it("reads picker rows and leaves out cards without an id", () => {
    const picker = wp.parsePicker({
      members: [],
      continue_together: [
        { item: { id: "s1", title: "Show" }, members: [{ user_id: "1", profile_id: "p", display_name: "Me", position_seconds: 30 }], next_up: { content_id: "e5", season_number: 1, episode_number: 5, member_count: 2 } },
        { item: {}, members: [] }
      ],
      watchlist_union: []
    });
    expect(picker.continueTogether).toHaveLength(1);
    expect(picker.continueTogether[0].item.Id).toBe("s1");
    expect(picker.continueTogether[0].nextUp).toMatchObject({ contentId: "e5", episodeNumber: 5 });
    expect(picker.sharedHistory).toBeUndefined();
    expect(wp.parsePicker({ shared_history: [] }).sharedHistory).toEqual([]);
  });
});

describe("errors", () => {
  it("reads the status from requestV2's error", () => {
    expect(wp.errorStatus(apiError("/watch-together/rooms/r1/ws-ticket", 409, "{}"))).toBe(409);
    expect(wp.errorStatus(authExpired("/watch-together/rooms"))).toBe(401);
    expect(wp.errorStatus(new NetworkError())).toBeUndefined();
  });

  it("treats 403, 404, 409 and 422 as the end of the room", () => {
    for (const status of [403, 404, 409, 422]) expect(wp.isTerminalRoomRefusal(apiError("/x", status))).toBe(true);
    for (const status of [401, 429, 500, 503]) expect(wp.isTerminalRoomRefusal(apiError("/x", status))).toBe(false);
  });
});
