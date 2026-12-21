/**
 * Watch Party (#329): Silo's watch-together rooms over the native v2 API
 * (`/api/v2/watch-together`). This file is the HTTP side; the room socket is in
 * `watchPartySocket.ts`. Shapes follow the server contract
 * (`contracts/api/v2/openapi.json`) and Android's shared client
 * (`WatchTogetherApi.kt`, `WatchTogetherModels.kt`, `WatchPartyV2Models.kt`).
 *
 * Every room call after create or join carries the room proof in `X-Room-Token`.
 * Responses that return a room also return renewed proof, which replaces the
 * old one on the `RoomProof` the caller holds (unless a later request's answer
 * already did), so the socket always mints its ticket with the newest proof.
 */
import { catalogCard, requestV2 } from "./silo";
export { roomSocketUrl } from "./silo";
import { randomUuid } from "./playback";
import type { Session, SiloItem } from "../types";

const BASE = "/watch-together";
export const ROOM_SOCKET_PROTOCOL = "silo.room.v2";

// ---------------------------------------------------------------------------
// Capabilities

export type WatchPartyCapabilities = {
  /** available, disabled, not_configured or unsupported: support, not health. */
  state: string;
  /** Whether this account and profile may use Watch Party. */
  allowed: boolean;
  stagedSelection: boolean;
  lobbyReady: boolean;
  connectionReplaced: boolean;
  selectionModeSwitch: boolean;
  memberState: boolean;
  picker: boolean;
  voteHostOverride: boolean;
  stopPlayback: boolean;
  maxMemberStateIds: number;
  /** `silo.room.v2`, or empty when the server has no room socket. */
  socketProtocol: string;
  partyUpgrades: boolean;
};

/** True when Hopper can offer Watch Party at all: the server serves rooms to this profile over the room socket Hopper speaks. */
export function watchPartyUsable(caps: WatchPartyCapabilities | undefined): boolean {
  return !!caps && caps.state === "available" && caps.allowed && caps.socketProtocol === ROOM_SOCKET_PROTOCOL;
}

export function parseCapabilities(raw: unknown): WatchPartyCapabilities {
  const o = record(raw);
  return {
    state: str(o.state) ?? "unsupported",
    allowed: o.allowed === true,
    stagedSelection: o.staged_selection === true,
    lobbyReady: o.lobby_ready === true,
    connectionReplaced: o.connection_replaced === true,
    selectionModeSwitch: o.selection_mode_switch === true,
    memberState: o.member_state === true,
    picker: o.picker === true,
    voteHostOverride: o.vote_host_override === true,
    stopPlayback: o.stop_playback === true,
    maxMemberStateIds: num(o.max_member_state_ids) ?? 0,
    socketProtocol: str(o.socket_protocol) ?? "",
    partyUpgrades: o.party_upgrades === true
  };
}

export async function getWatchPartyCapabilities(session: Session): Promise<WatchPartyCapabilities> {
  return parseCapabilities(await requestV2<unknown>(session, `${BASE}/capabilities`));
}

// ---------------------------------------------------------------------------
// The room snapshot

export type RoomPhase = "lobby" | "playing" | "ended" | "unknown";
export type RoomPlaybackState = "idle" | "waiting" | "paused" | "playing" | "unknown";
export type SelectionMode = "host_pick" | "vote";
export type GuestControlPolicy = "host_only" | "guest_play_pause";

export type RoomMember = {
  userId: string;
  profileId: string;
  displayName: string;
  isHost: boolean;
  isSelf: boolean;
  connected: boolean;
  lobbyReady: boolean;
  isReady: boolean;
  isBuffering: boolean;
  isSyncing: boolean;
};

/** The countdown to the next episode while a party moves on together. */
export type RoomUpNext = { transitionId: string; startsAt: string; readyCount: number; participantCount: number };

export type RoomSnapshot = {
  roomId: string;
  phase: RoomPhase;
  playbackState: RoomPlaybackState;
  selectionMode: SelectionMode | "unknown";
  selectionRevision: number;
  selectedContentId?: string;
  selectedFileId?: string;
  selectedLibraryId?: string;
  /** The join code guests type. */
  code: string;
  guestControlPolicy: GuestControlPolicy;
  guestsCanSeek: boolean;
  isPaused: boolean;
  anchorPositionSeconds: number;
  /** RFC 3339; the room's position was `anchorPositionSeconds` at this instant. */
  anchorUpdatedAt: string;
  generation: number;
  memberCount: number;
  hostConnected: boolean;
  selfRole: "host" | "guest" | "unknown";
  selfCanControlTransport: boolean;
  selfCanManageRoom: boolean;
  /** Older servers leave it out: then it follows transport control. */
  selfCanSeek: boolean;
  selfIgnoreWait: boolean;
  attachedSessionId?: string;
  invitePath?: string;
  autoAdvance: boolean;
  resumePositionSeconds?: number;
  upNext?: RoomUpNext;
  preparationPending: boolean;
  members: RoomMember[];
};

const PHASES: RoomPhase[] = ["lobby", "playing", "ended"];
const PLAYBACK_STATES: RoomPlaybackState[] = ["idle", "waiting", "paused", "playing"];

/**
 * Reads a room snapshot from HTTP or the socket, leniently: values the server
 * may add later read as "unknown", and ids come as strings or numbers (the
 * socket sends `user_id` as a number). Null when there is no room id.
 */
export function parseRoomSnapshot(raw: unknown): RoomSnapshot | null {
  const o = record(raw);
  const roomId = id(o.room_id);
  if (!roomId) return null;
  const phase = str(o.phase);
  const playbackState = str(o.playback_state);
  const mode = str(o.selection_mode);
  const role = str(o.self_role);
  const canControl = o.self_can_control_transport === true;
  const upNext = record(o.up_next);
  const transitionId = str(upNext.transition_id);
  const startsAt = str(upNext.starts_at);
  return {
    roomId,
    phase: PHASES.includes(phase as RoomPhase) ? phase as RoomPhase : "unknown",
    playbackState: PLAYBACK_STATES.includes(playbackState as RoomPlaybackState) ? playbackState as RoomPlaybackState : "unknown",
    selectionMode: mode === "host_pick" || mode === "vote" ? mode : "unknown",
    selectionRevision: num(o.selection_revision) ?? 0,
    selectedContentId: id(o.selected_content_id),
    selectedFileId: id(o.selected_file_id),
    selectedLibraryId: id(o.selected_library_id),
    code: str(o.code) ?? "",
    guestControlPolicy: str(o.guest_control_policy) === "guest_play_pause" ? "guest_play_pause" : "host_only",
    guestsCanSeek: o.guests_can_seek === true,
    isPaused: o.is_paused === true,
    anchorPositionSeconds: num(o.anchor_position_seconds) ?? 0,
    anchorUpdatedAt: str(o.anchor_updated_at) ?? "",
    generation: num(o.generation) ?? 0,
    memberCount: num(o.member_count) ?? 0,
    hostConnected: o.host_connected === true,
    selfRole: role === "host" || role === "guest" ? role : "unknown",
    selfCanControlTransport: canControl,
    selfCanManageRoom: o.self_can_manage_room === true,
    selfCanSeek: typeof o.self_can_seek === "boolean" ? o.self_can_seek : canControl,
    selfIgnoreWait: o.self_ignore_wait === true,
    attachedSessionId: str(o.attached_session_id) || undefined,
    invitePath: str(o.invite_path) || undefined,
    autoAdvance: o.auto_advance !== false,
    resumePositionSeconds: num(o.resume_position_seconds),
    upNext: transitionId && startsAt ? {
      transitionId,
      startsAt,
      readyCount: num(upNext.ready_count) ?? 0,
      participantCount: num(upNext.participant_count) ?? 0
    } : undefined,
    preparationPending: o.preparation_pending === true,
    members: array(o.members).map(parseMember).filter((m): m is RoomMember => !!m)
  };
}

function parseMember(raw: unknown): RoomMember | null {
  const o = record(raw);
  const userId = id(o.user_id);
  if (!userId) return null;
  return {
    userId,
    profileId: id(o.profile_id) ?? "",
    displayName: str(o.display_name) ?? "",
    isHost: o.is_host === true,
    isSelf: o.is_self === true,
    connected: o.connected === true,
    lobbyReady: o.lobby_ready === true,
    isReady: o.is_ready === true,
    isBuffering: o.is_buffering === true,
    isSyncing: o.is_syncing === true
  };
}

// ---------------------------------------------------------------------------
// Room proof and room calls

/**
 * The room proof for one room. Calls that answer with a room replace `token`
 * with the renewed proof, so keep one object per room and pass it everywhere.
 */
export type RoomProof = { roomId: string; token: string };

const roomPath = (roomId: string, rest = "") => `${BASE}/rooms/${encodeURIComponent(roomId)}${rest}`;
const proofHeaders = (proof: RoomProof) => ({ "X-Room-Token": proof.token });

/**
 * Reads a `{room, room_access_token}` answer. A room other than the one asked
 * for, or no proof, is refused rather than shown.
 */
function readRoomAnswer(raw: unknown, expectRoomId?: string): { room: RoomSnapshot; token: string } {
  const o = record(raw);
  const room = parseRoomSnapshot(o.room);
  const token = str(o.room_access_token);
  if (!room) throw new Error("Watch Party: the server's answer has no room");
  if (expectRoomId && room.roomId !== expectRoomId) throw new Error("Watch Party: the server answered for another room");
  if (!token) throw new Error("Watch Party: the server's answer has no room proof");
  return { room, token };
}

/**
 * Per proof: the number of the last request sent, and of the request whose
 * answer last renewed it. Answers can arrive out of order; an older request's
 * proof never replaces a newer one's.
 */
const proofOrder = new WeakMap<RoomProof, { sent: number; applied: number }>();

async function roomCall(session: Session, proof: RoomProof, rest: string, init: RequestInit = {}): Promise<RoomSnapshot> {
  const order = proofOrder.get(proof) ?? { sent: 0, applied: 0 };
  proofOrder.set(proof, order);
  const sequence = ++order.sent;
  const raw = await requestV2<unknown>(session, roomPath(proof.roomId, rest), {
    ...init,
    headers: { ...(init.headers as Record<string, string> | undefined), ...proofHeaders(proof) }
  });
  const answer = readRoomAnswer(raw, proof.roomId);
  if (sequence > order.applied) {
    order.applied = sequence;
    proof.token = answer.token;
  }
  return answer.room;
}

export type RoomEntry = { room: RoomSnapshot; proof: RoomProof };

/**
 * Creates a room with this profile as host. The room id is the caller's own
 * UUID: retrying with the same id after an uncertain answer returns the same
 * room rather than making a second one, so pass the same `roomId` to a retry.
 */
export async function createRoom(session: Session, selectionMode: SelectionMode, roomId = randomUuid()): Promise<RoomEntry> {
  const raw = await requestV2<unknown>(session, `${BASE}/rooms`, {
    method: "POST",
    body: JSON.stringify({ room_id: roomId, selection_mode: selectionMode })
  });
  const { room, token } = readRoomAnswer(raw, roomId);
  return { room, proof: { roomId: room.roomId, token } };
}

/** Joins by the code a guest types, or by an invite link's token. Membership itself starts when the socket connects. */
export async function joinRoom(session: Session, invite: { code: string } | { joinToken: string }): Promise<RoomEntry> {
  const body = "code" in invite ? { code: normalizeJoinCode(invite.code) } : { join_token: invite.joinToken };
  const raw = await requestV2<unknown>(session, `${BASE}/join`, { method: "POST", body: JSON.stringify(body) });
  const { room, token } = readRoomAnswer(raw);
  return { room, proof: { roomId: room.roomId, token } };
}

/** What a typed join code is sent as: spaces and dashes a viewer may add are dropped, letters upper-cased. */
export function normalizeJoinCode(code: string): string {
  return code.replace(/[\s-]+/g, "").toUpperCase();
}

/** Reads the room and renews its proof. */
export function getRoom(session: Session, proof: RoomProof): Promise<RoomSnapshot> {
  return roomCall(session, proof, "");
}

/** Ends the room for everyone (host only). */
export async function closeRoom(session: Session, proof: RoomProof): Promise<void> {
  await requestV2<void>(session, roomPath(proof.roomId), { method: "DELETE", headers: proofHeaders(proof) });
}

/** Host only. Leaving `guestsCanSeek` out clears it, as the server reads an omission. */
export function updatePolicy(session: Session, proof: RoomProof, policy: GuestControlPolicy, guestsCanSeek?: boolean): Promise<RoomSnapshot> {
  const body: Record<string, unknown> = { guest_control_policy: policy };
  if (guestsCanSeek !== undefined) body.guests_can_seek = guestsCanSeek;
  return roomCall(session, proof, "/policy", { method: "PATCH", body: JSON.stringify(body) });
}

export type RoomSelection = { contentId: string; fileId?: string; libraryId?: string };

function selectionBody(selection: RoomSelection) {
  const body: Record<string, string> = { content_id: selection.contentId };
  if (selection.fileId) body.file_id = selection.fileId;
  if (selection.libraryId) body.library_id = selection.libraryId;
  return JSON.stringify(body);
}

/** Host, host-pick lobby: puts a title in the lobby without starting it. */
export function stageSelection(session: Session, proof: RoomProof, selection: RoomSelection): Promise<RoomSnapshot> {
  return roomCall(session, proof, "/staged-selection", { method: "PUT", body: selectionBody(selection) });
}

/** Host, host-pick room: selects and starts at once. Never retried: an uncertain answer is read back with `getRoom`. */
export function selectNow(session: Session, proof: RoomProof, selection: RoomSelection): Promise<RoomSnapshot> {
  return roomCall(session, proof, "/selection", { method: "PUT", body: selectionBody(selection) });
}

/** Host: starts the staged title for everyone. A room already playing answers unchanged. */
export function startPlayback(session: Session, proof: RoomProof): Promise<RoomSnapshot> {
  return roomCall(session, proof, "/playback/start", { method: "POST" });
}

/** Host: returns everyone to the lobby with the same title staged, without ending the room. */
export function stopPlayback(session: Session, proof: RoomProof): Promise<RoomSnapshot> {
  return roomCall(session, proof, "/playback/stop", { method: "POST" });
}

/** Host, lobby only: switches between host picks and voting. Drops the staged title; suggestions stay. */
export function setSelectionMode(session: Session, proof: RoomProof, mode: SelectionMode): Promise<RoomSnapshot> {
  return roomCall(session, proof, "/selection-mode", { method: "PATCH", body: JSON.stringify({ selection_mode: mode }) });
}

export type SourceFallbackReason = "no_alternate_version" | "hdr_transcode_unsupported" | "subtitle_conversion_unsupported" | "transcoding_disabled";

/** Any member: this TV can't play the room's file; the server moves the room to a lower-ranked version of the same edition. */
export function reportSourceFallback(session: Session, proof: RoomProof, selectionRevision: number, failedFileId: string, reason: SourceFallbackReason): Promise<RoomSnapshot> {
  return roomCall(session, proof, "/source-fallback", {
    method: "POST",
    body: JSON.stringify({ selection_revision: selectionRevision, failed_file_id: failedFileId, reason })
  });
}

// ---------------------------------------------------------------------------
// Suggestions (voting)

export type Suggestion = {
  id: string;
  roomId: string;
  suggesterUserId: string;
  suggesterProfileId: string;
  contentId: string;
  contentType: "movie" | "episode";
  title: string;
  subtitle: string;
  posterUrl: string;
  note: string;
  voteCount: number;
  /** Always false in the socket's `suggestions_update`; keep the value read over HTTP. */
  votedByMe: boolean;
  createdAt: string;
};

export function parseSuggestion(raw: unknown): Suggestion | null {
  const o = record(raw);
  const sid = id(o.id);
  const contentId = id(o.content_id);
  if (!sid || !contentId) return null;
  return {
    id: sid,
    roomId: id(o.room_id) ?? "",
    suggesterUserId: id(o.suggester_user_id) ?? "",
    suggesterProfileId: id(o.suggester_profile_id) ?? "",
    contentId,
    contentType: str(o.content_type) === "episode" ? "episode" : "movie",
    title: str(o.title) ?? "",
    subtitle: str(o.subtitle) ?? "",
    posterUrl: str(o.poster_url) ?? "",
    note: str(o.note) ?? "",
    voteCount: num(o.vote_count) ?? 0,
    votedByMe: o.voted_by_me === true,
    createdAt: str(o.created_at) ?? ""
  };
}

/** Every suggestion in the room (at most 200), in the order they were made, following the cursor. */
export async function listSuggestions(session: Session, proof: RoomProof): Promise<Suggestion[]> {
  const out: Suggestion[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < 10; page += 1) {
    const query = new URLSearchParams({ limit: "100" });
    if (cursor) query.set("cursor", cursor);
    const raw = record(await requestV2<unknown>(session, `${roomPath(proof.roomId, "/suggestions")}?${query}`, { headers: proofHeaders(proof) }));
    for (const item of array(raw.items)) {
      const parsed = parseSuggestion(item);
      if (parsed) out.push(parsed);
    }
    const info = record(raw.page);
    cursor = info.has_more === true ? str(info.next_cursor) : undefined;
    if (!cursor) break;
  }
  return out;
}

export type SuggestionDraft = {
  /** The caller's own UUID: a retry of the same draft reuses it, so it is never suggested twice. */
  suggestionId: string;
  contentId: string;
  contentType: "movie" | "episode";
  title: string;
  subtitle?: string;
  posterUrl?: string;
  note?: string;
};

export function newSuggestionDraft(fields: Omit<SuggestionDraft, "suggestionId">): SuggestionDraft {
  return { suggestionId: randomUuid(), ...fields };
}

export async function createSuggestion(session: Session, proof: RoomProof, draft: SuggestionDraft): Promise<string> {
  const body: Record<string, string> = {
    suggestion_id: draft.suggestionId,
    content_id: draft.contentId,
    content_type: draft.contentType,
    title: draft.title
  };
  if (draft.subtitle) body.subtitle = draft.subtitle;
  if (draft.posterUrl) body.poster_url = draft.posterUrl;
  if (draft.note) body.note = draft.note;
  const raw = record(await requestV2<unknown>(session, roomPath(proof.roomId, "/suggestions"), {
    method: "POST",
    body: JSON.stringify(body),
    headers: proofHeaders(proof)
  }));
  return id(raw.suggestion_id) ?? draft.suggestionId;
}

/** The suggester or the host. */
export async function deleteSuggestion(session: Session, proof: RoomProof, suggestionId: string): Promise<void> {
  await requestV2<void>(session, roomPath(proof.roomId, `/suggestions/${encodeURIComponent(suggestionId)}`), { method: "DELETE", headers: proofHeaders(proof) });
}

export async function setVote(session: Session, proof: RoomProof, suggestionId: string, voted: boolean): Promise<void> {
  await requestV2<void>(session, roomPath(proof.roomId, `/suggestions/${encodeURIComponent(suggestionId)}/vote`), {
    method: voted ? "POST" : "DELETE",
    headers: proofHeaders(proof)
  });
}

/** Host: makes a suggestion the room's selection. Never retried. */
export function promoteSuggestion(session: Session, proof: RoomProof, suggestionId: string): Promise<RoomSnapshot> {
  return roomCall(session, proof, "/suggestions/promote", { method: "POST", body: JSON.stringify({ suggestion_id: suggestionId }) });
}

// ---------------------------------------------------------------------------
// What members have watched, and the picker's rows

export type MemberWatchState = {
  userId: string;
  profileId: string;
  state: "unseen" | "in_progress" | "watched";
  positionSeconds?: number;
  durationSeconds?: number;
  onWatchlist: boolean;
};

export type MemberStates = {
  members: RoomMember[];
  /** By content id, for the accessible ids asked for. */
  items: Map<string, MemberWatchState[]>;
};

export function parseMemberStates(raw: unknown): MemberStates {
  const o = record(raw);
  const items = new Map<string, MemberWatchState[]>();
  for (const entry of array(o.items)) {
    const e = record(entry);
    const contentId = id(e.content_id);
    if (!contentId) continue;
    items.set(contentId, array(e.members).map((m) => {
      const r = record(m);
      const state = str(r.state);
      return {
        userId: id(r.user_id) ?? "",
        profileId: id(r.profile_id) ?? "",
        state: state === "in_progress" || state === "watched" ? state : "unseen",
        positionSeconds: num(r.position_seconds),
        durationSeconds: num(r.duration_seconds),
        onWatchlist: r.on_watchlist === true
      } satisfies MemberWatchState;
    }));
  }
  return { members: array(o.members).map(parseMember).filter((m): m is RoomMember => !!m), items };
}

/** What each connected member has watched of these titles. Sent in batches of the server's limit (200). */
export async function getMemberStates(session: Session, proof: RoomProof, contentIds: string[], maxIds = 200): Promise<MemberStates> {
  const unique = [...new Set(contentIds.filter(Boolean))];
  const result: MemberStates = { members: [], items: new Map() };
  const size = Math.max(1, Math.min(200, maxIds));
  for (let start = 0; start < unique.length; start += size) {
    const raw = await requestV2<unknown>(session, roomPath(proof.roomId, "/member-state"), {
      method: "POST",
      body: JSON.stringify({ content_ids: unique.slice(start, start + size) }),
      headers: proofHeaders(proof)
    });
    const page = parseMemberStates(raw);
    result.members = page.members;
    page.items.forEach((value, key) => result.items.set(key, value));
  }
  return result;
}

export type PickerMember = { userId: string; profileId: string; displayName: string; positionSeconds?: number; durationSeconds?: number };
export type PickerNextUp = { contentId: string; seasonNumber: number; episodeNumber: number; title?: string; memberCount: number };
export type PickerEntry = { item: SiloItem; members: PickerMember[]; nextUp?: PickerNextUp; resumePositionSeconds?: number };
export type RoomPicker = {
  members: RoomMember[];
  continueTogether: PickerEntry[];
  watchlistUnion: PickerEntry[];
  /** Absent where the server keeps no shared history; Continue Together stands in. */
  sharedHistory?: PickerEntry[];
  hiddenPersonal: string[];
};

function parsePickerEntry(raw: unknown): PickerEntry | null {
  const o = record(raw);
  const itemRaw = record(o.item);
  if (!Object.keys(itemRaw).length) return null;
  const item = catalogCard(itemRaw);
  if (!item.Id) return null;
  const next = record(o.next_up);
  const nextId = id(next.content_id);
  return {
    item,
    members: array(o.members).map((m) => {
      const r = record(m);
      return {
        userId: id(r.user_id) ?? "",
        profileId: id(r.profile_id) ?? "",
        displayName: str(r.display_name) ?? "",
        positionSeconds: num(r.position_seconds),
        durationSeconds: num(r.duration_seconds)
      };
    }),
    nextUp: nextId ? {
      contentId: nextId,
      seasonNumber: num(next.season_number) ?? 0,
      episodeNumber: num(next.episode_number) ?? 0,
      title: str(next.title) || undefined,
      memberCount: num(next.member_count) ?? 0
    } : undefined,
    resumePositionSeconds: num(o.resume_position_seconds)
  };
}

export function parsePicker(raw: unknown): RoomPicker {
  const o = record(raw);
  const entries = (value: unknown) => array(value).map(parsePickerEntry).filter((e): e is PickerEntry => !!e);
  return {
    members: array(o.members).map(parseMember).filter((m): m is RoomMember => !!m),
    continueTogether: entries(o.continue_together),
    watchlistUnion: entries(o.watchlist_union),
    sharedHistory: o.shared_history === undefined || o.shared_history === null ? undefined : entries(o.shared_history),
    hiddenPersonal: array(o.hidden_personal).map(str).filter((s): s is string => !!s)
  };
}

/** The rows the room's picker leads with: watching together, shared history and everyone's watchlists. */
export async function getRoomPicker(session: Session, proof: RoomProof): Promise<RoomPicker> {
  return parsePicker(await requestV2<unknown>(session, roomPath(proof.roomId, "/picker"), { headers: proofHeaders(proof) }));
}

// ---------------------------------------------------------------------------
// The socket ticket

export type RoomTicket = { ticket: string; expiresIn: number; maxConnectionSeconds: number; protocol: string };

export async function mintRoomTicket(session: Session, proof: RoomProof): Promise<RoomTicket> {
  const raw = record(await requestV2<unknown>(session, roomPath(proof.roomId, "/ws-ticket"), { method: "POST", headers: proofHeaders(proof) }));
  const ticket = str(raw.ticket);
  if (!ticket) throw new Error("Watch Party: the server's ticket is empty");
  return {
    ticket,
    expiresIn: num(raw.expires_in) ?? 0,
    maxConnectionSeconds: num(raw.max_connection_seconds) ?? 300,
    protocol: str(raw.protocol) ?? ""
  };
}

/** The HTTP status in an error `requestV2` threw ("<path>: 403 Forbidden: ..."), 401 for AUTH_EXPIRED. */
export function errorStatus(error: unknown): number | undefined {
  const message = error instanceof Error ? error.message : String(error ?? "");
  if (message === "AUTH_EXPIRED") return 401;
  const match = /: (\d{3})(?: |$)/.exec(message);
  return match ? Number(match[1]) : undefined;
}

/** Refusals that end a room for this TV: no proof, no room, the room ended, or a request the server won't take. */
export function isTerminalRoomRefusal(error: unknown): boolean {
  const status = errorStatus(error);
  return status === 403 || status === 404 || status === 409 || status === 422;
}

// ---------------------------------------------------------------------------
// Lenient readers

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function array(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function str(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

function num(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

/** An opaque id: a non-empty string, or a number the socket sends in its place. */
function id(value: unknown): string | undefined {
  if (typeof value === "string") return value || undefined;
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return undefined;
}
