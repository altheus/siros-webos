/**
 * Watch Party's room socket (#329), protocol `silo.room.v2`.
 *
 * Each connection mints a single-use ticket (`POST .../rooms/<id>/ws-ticket`
 * with the room proof) and offers exactly `silo.room.v2` and
 * `silo.ticket.<ticket>`, in that order; no credential goes in the URL. The
 * server closes a connection within five minutes, so this closes it first at
 * the ticket's `max_connection_seconds` and connects again with a new ticket.
 * Other drops reconnect with a backoff of 1 s doubling to 30 s, held while the
 * app is hidden, as the events socket does (`events.ts`).
 *
 * Three things end the connection for good: `room_closed` (the room ended),
 * `connection_replaced` (this profile joined on another device; only the
 * viewer choosing to rejoin may take it back), and a ticket refusal of 403,
 * 404, 409 or 422. Each arrives once as an event; nothing reconnects after it.
 * The frame shapes follow the server's realtime document and Android's
 * `decodeRoomFrame` (`WatchTogetherRealtimeClient.kt`).
 */
import {
  errorStatus,
  getRoom,
  isTerminalRoomRefusal,
  mintRoomTicket,
  parseRoomSnapshot,
  parseSuggestion,
  ROOM_SOCKET_PROTOCOL,
  roomSocketUrl,
  type RoomProof,
  type RoomSnapshot,
  type Suggestion
} from "./watchParty";
import type { Session } from "../types";

const INITIAL_BACKOFF_MS = 1_000;
const MAX_BACKOFF_MS = 30_000;

export type TransportAction = "play" | "pause" | "seek";

/** An instruction for every member's player: do `action` at `executeAt`, from the room's position then. */
export type TransportCommand = {
  commandId: string;
  sessionId: string;
  selectionRevision: number;
  action: TransportAction;
  positionSeconds: number;
  /** RFC 3339. */
  executeAt: string;
  issuedAt: string;
  playbackState: "idle" | "waiting" | "paused" | "playing";
};

export type PartyActivity = { eventId: string; actorName: string; action: string; positionSeconds?: number };

export type RoomEvent =
  /** A connection is open and frames can be sent. */
  | { type: "opened" }
  | { type: "snapshot"; room: RoomSnapshot }
  | { type: "transport_command"; command: TransportCommand }
  | { type: "suggestions"; suggestions: Suggestion[] }
  | { type: "activity"; activity: PartyActivity }
  | { type: "party_result"; requestId: string; action: string; ok: boolean }
  /** A clock sample: `receivedAtMs` is `Date.now()` when the frame arrived. */
  | { type: "pong"; clientSentAt: string; serverReceivedAt: string; serverSentAt: string; receivedAtMs: number }
  /** The server refused one request; the room goes on. */
  | { type: "error"; code: string; message: string }
  /** A known frame that didn't read: read the room again rather than drop state. */
  | { type: "malformed"; frameType: string }
  /** The connection dropped and will be made again. */
  | { type: "disconnected" }
  /** Terminal: the room ended (`host_left`, or `not_found`/`ended` at connect). */
  | { type: "room_closed"; reason?: string }
  /** Terminal for this TV: the profile joined on another device. The room goes on. */
  | { type: "connection_replaced"; reason?: string }
  /** Terminal: the server refused this TV a ticket (status), or the socket isn't `silo.room.v2`. */
  | { type: "refused"; status?: number };

const TRANSPORT_ACTIONS: TransportAction[] = ["play", "pause", "seek"];
const COMMAND_STATES: TransportCommand["playbackState"][] = ["idle", "waiting", "paused", "playing"];

/**
 * Reads one server frame. Never throws: anything that isn't a JSON object
 * with a known `type` is null and ignored.
 */
export function decodeRoomFrame(raw: string, receivedAtMs = Date.now()): RoomEvent | null {
  let frame: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    frame = parsed as Record<string, unknown>;
  } catch {
    return null;
  }
  const type = typeof frame.type === "string" ? frame.type : "";
  const text = (key: string) => (typeof frame[key] === "string" ? frame[key] as string : "");
  const reason = typeof frame.reason === "string" ? frame.reason : undefined;

  switch (type) {
    case "snapshot": {
      const room = parseRoomSnapshot(frame.room);
      return room ? { type, room } : { type: "malformed", frameType: type };
    }
    case "transport_command": {
      const command = parseTransportCommand(frame.command);
      return command ? { type, command } : { type: "malformed", frameType: type };
    }
    case "suggestions_update": {
      if (!Array.isArray(frame.suggestions)) return { type: "malformed", frameType: type };
      const suggestions = frame.suggestions.map(parseSuggestion);
      if (suggestions.some((s) => !s)) return { type: "malformed", frameType: type };
      return { type: "suggestions", suggestions: suggestions as Suggestion[] };
    }
    case "room_activity": {
      const eventId = text("event_id");
      const actorName = text("actor_name");
      if (!eventId || !actorName) return null;
      const position = frame.position_seconds;
      return {
        type: "activity",
        activity: { eventId, actorName, action: text("action"), positionSeconds: typeof position === "number" && Number.isFinite(position) ? position : undefined }
      };
    }
    case "party_result": {
      const requestId = text("request_id");
      const action = text("action");
      if (!requestId || !action || typeof frame.ok !== "boolean") return null;
      return { type, requestId, action, ok: frame.ok };
    }
    case "room_closed":
      return { type, reason };
    case "connection_replaced":
      return { type, reason };
    case "pong":
      return { type, clientSentAt: text("client_sent_at"), serverReceivedAt: text("server_received_at"), serverSentAt: text("server_sent_at"), receivedAtMs };
    case "error":
      return { type, code: text("code"), message: text("message") };
    default:
      return null;
  }
}

/**
 * A command must say what to do, when, and what state the room ends in; one
 * without them can't be applied safely, so it reads as malformed and the room
 * is read again. The server always sends all three.
 */
export function parseTransportCommand(raw: unknown): TransportCommand | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  const action = o.action as TransportAction;
  const playbackState = o.playback_state as TransportCommand["playbackState"];
  const executeAt = typeof o.execute_at === "string" ? o.execute_at : "";
  const commandId = typeof o.command_id === "string" ? o.command_id : "";
  if (!commandId || !TRANSPORT_ACTIONS.includes(action) || !COMMAND_STATES.includes(playbackState)) return null;
  if (!executeAt || !Number.isFinite(Date.parse(executeAt))) return null;
  const position = typeof o.position_seconds === "number" && Number.isFinite(o.position_seconds) ? o.position_seconds : 0;
  const revision = typeof o.selection_revision === "number" ? o.selection_revision : 0;
  return {
    commandId,
    sessionId: typeof o.session_id === "string" ? o.session_id : "",
    selectionRevision: revision,
    action,
    positionSeconds: position,
    executeAt,
    issuedAt: typeof o.issued_at === "string" ? o.issued_at : "",
    playbackState
  };
}

/** What this TV sends. Field names are the wire's. */
export type RoomClientFrame =
  /** Ties this member's playback session to the room. */
  | { type: "attach_session"; session_id: string }
  /** Asks the room to play, pause or seek for everyone (the host, or a guest the policy allows). */
  | { type: "transport_request"; action: TransportAction; position_seconds?: number; is_paused: boolean; intent?: string }
  /** The player's position, every 1.5 s; while the room waits, with `command_id` and `is_ready` it acknowledges that command. */
  | { type: "state_report"; session_id: string; position_seconds: number; is_paused: boolean; command_id?: string; is_ready?: boolean }
  /** The player has applied the waiting command. */
  | { type: "ready"; session_id: string; position_seconds: number; is_paused: boolean; command_id?: string }
  | { type: "buffering"; session_id: string; position_seconds: number; is_paused: boolean }
  /** Lobby check-in; advisory, the host can start anyway. */
  | { type: "lobby_ready"; ready: boolean }
  | { type: "ping"; client_sent_at: string }
  /** Which party upgrades this TV takes part in. Sent after every connect when the server lists `party_upgrades`. */
  | { type: "party_features"; preparation: boolean }
  /** A session prepared for the next episode showed its first advancing frame after the room released it. */
  | { type: "party_started"; session_id: string };

export type RoomConnection = {
  /** Sends on the open connection. False when there is none: the frame is dropped, not queued. */
  send(frame: RoomClientFrame): boolean;
  /** Closes for good. No event follows. */
  close(): void;
};

export type RoomSocketOptions = {
  /** Sent after every connect, when the server lists `party_upgrades`. */
  partyFeatures?: { preparation: boolean };
};

export function connectRoomSocket(
  session: Session,
  proof: RoomProof,
  onEvent: (event: RoomEvent) => void,
  options: RoomSocketOptions = {}
): RoomConnection {
  let stopped = false;
  let socket: WebSocket | undefined;
  let openSocket: WebSocket | undefined;
  let retryTimer: number | undefined;
  let renewTimer: number | undefined;
  let backoff = INITIAL_BACKOFF_MS;

  const emit = (event: RoomEvent) => {
    if (!stopped) onEvent(event);
  };

  /** Ends the engagement after a terminal event: no reconnect, no ticket renewal. */
  const finish = (event: RoomEvent) => {
    if (stopped) return;
    // Stop first, so a handler that throws can't leave the socket reconnecting.
    shutdown();
    onEvent(event);
  };

  const clearTimers = () => {
    if (retryTimer !== undefined) window.clearTimeout(retryTimer);
    if (renewTimer !== undefined) window.clearTimeout(renewTimer);
    retryTimer = undefined;
    renewTimer = undefined;
  };

  const onVisible = () => {
    if (!stopped && document.visibilityState === "visible") void open();
  };

  const scheduleRetry = () => {
    if (stopped) return;
    retryTimer = window.setTimeout(() => {
      retryTimer = undefined;
      if (stopped) return;
      if (document.visibilityState === "hidden") {
        document.addEventListener("visibilitychange", onVisible, { once: true });
        return;
      }
      void open();
    }, backoff);
    backoff = Math.min(backoff * 2, MAX_BACKOFF_MS);
  };

  async function open() {
    if (stopped) return;
    let ticket: Awaited<ReturnType<typeof mintRoomTicket>>;
    try {
      ticket = await mintRoomTicket(session, proof);
    } catch (error) {
      if (isTerminalRoomRefusal(error)) finish({ type: "refused", status: errorStatus(error) });
      else scheduleRetry();
      return;
    }
    if (stopped) return;
    if (ticket.expiresIn <= 0) {
      // The access token or the room proof has under a second left: renew the proof, then mint again.
      try {
        const room = await getRoom(session, proof);
        emit({ type: "snapshot", room });
      } catch (error) {
        if (isTerminalRoomRefusal(error)) { finish({ type: "refused", status: errorStatus(error) }); return; }
      }
      scheduleRetry();
      return;
    }
    let ws: WebSocket;
    try {
      ws = new WebSocket(roomSocketUrl(session, proof.roomId), [ROOM_SOCKET_PROTOCOL, `silo.ticket.${ticket.ticket}`]);
    } catch {
      scheduleRetry();
      return;
    }
    socket = ws;
    /** Closed by this side to renew before the server's five-minute limit: connect again at once. */
    let renewing = false;
    ws.onopen = () => {
      if (stopped || socket !== ws) return;
      if (ws.protocol !== ROOM_SOCKET_PROTOCOL) {
        finish({ type: "refused" });
        return;
      }
      backoff = INITIAL_BACKOFF_MS;
      openSocket = ws;
      emit({ type: "opened" });
      if (options.partyFeatures) ws.send(JSON.stringify({ type: "party_features", preparation: options.partyFeatures.preparation }));
      renewTimer = window.setTimeout(() => {
        renewTimer = undefined;
        renewing = true;
        ws.close(1000, "renew");
      }, Math.max(1, ticket.maxConnectionSeconds) * 1000);
    };
    ws.onmessage = (message) => {
      if (stopped || socket !== ws) return;
      const event = decodeRoomFrame(String(message.data));
      if (!event) return;
      if (event.type === "room_closed" || event.type === "connection_replaced") finish(event);
      else emit(event);
    };
    ws.onclose = () => {
      if (socket !== ws) return;
      socket = undefined;
      openSocket = undefined;
      if (renewTimer !== undefined) { window.clearTimeout(renewTimer); renewTimer = undefined; }
      if (stopped) return;
      emit({ type: "disconnected" });
      if (renewing) void open();
      else scheduleRetry();
    };
    ws.onerror = () => ws.close();
  }

  function shutdown() {
    stopped = true;
    document.removeEventListener("visibilitychange", onVisible);
    clearTimers();
    const ws = socket;
    socket = undefined;
    openSocket = undefined;
    ws?.close(1000);
  }

  void open();

  return {
    send(frame) {
      const ws = openSocket;
      if (stopped || !ws || ws.readyState !== 1) return false;
      try {
        ws.send(JSON.stringify(frame));
        return true;
      } catch {
        return false;
      }
    },
    close: shutdown
  };
}

