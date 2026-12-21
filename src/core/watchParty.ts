/**
 * The Watch Party this TV is in (#329): one at a time, shared by every screen that shows it.
 * It holds the room's proof, the last snapshot and the room socket, and tells subscribers when
 * any of them change. Leaving closes the socket; the server keeps the member's seat for a
 * while, and a host's party ends two minutes after the host leaves unless they come back.
 *
 * Until the synchronised player exists, Watch Party shows in development builds only
 * (`watchPartyEnabled`), so a release never offers a party it can't play.
 */
import {
  closeRoom,
  createRoom,
  getMemberStates,
  getRoom,
  getRoomPicker,
  getWatchPartyCapabilities,
  joinRoom,
  stageSelection,
  startPlayback,
  stopPlayback,
  updatePolicy,
  type GuestControlPolicy,
  type MemberStates,
  type RoomPicker,
  type RoomProof,
  type RoomSelection,
  type RoomSnapshot,
  type WatchPartyCapabilities
} from "../api/watchParty";
import { connectRoomSocket, type RoomConnection, type RoomEvent } from "../api/watchPartySocket";
import type { Session } from "../types";

/** Shown in development builds only, until the synchronised player lands. */
export function watchPartyEnabled(): boolean {
  return typeof __APP_DEV_BUILD__ !== "undefined" && __APP_DEV_BUILD__;
}

export type PartyConnection = "connecting" | "open" | "reconnecting";

/** Why this TV's party ended. */
export type PartyEndReason = "ended" | "replaced" | "lost";

export type PartyState = {
  /** The signed-in server, user and profile the party belongs to. */
  owner: string;
  proof: RoomProof;
  room: RoomSnapshot;
  connection: PartyConnection;
  /** The server refused one request over the socket, in its words. */
  notice?: string;
};

export type PartyEnded = { roomId: string; reason: PartyEndReason };

type Listener = () => void;

let party: PartyState | null = null;
let ended: PartyEnded | null = null;
let socket: RoomConnection | null = null;
let partySession: Session | null = null;
const listeners = new Set<Listener>();
const capabilities = new Map<string, WatchPartyCapabilities>();

export function ownerKey(session: Session): string {
  return `${session.serverUrl}|${session.userId}|${session.profileId ?? ""}`;
}

export function currentParty(): PartyState | null {
  return party;
}

/** Why the last party ended, until the viewer starts or joins another. */
export function lastEnded(): PartyEnded | null {
  return ended;
}

export function subscribeParty(listener: Listener): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

function publish() {
  for (const listener of [...listeners]) listener();
}

/** The server's Watch Party document, read once per sign-in and profile unless `force`. A failed read keeps the last answer. */
export async function partyCapabilities(session: Session, force = false): Promise<WatchPartyCapabilities> {
  const key = ownerKey(session);
  const known = capabilities.get(key);
  if (known && !force) return known;
  try {
    const caps = await getWatchPartyCapabilities(session);
    capabilities.set(key, caps);
    return caps;
  } catch (error) {
    if (known) return known;
    throw error;
  }
}

export function knownCapabilities(session: Session): WatchPartyCapabilities | undefined {
  return capabilities.get(ownerKey(session));
}

function adopt(session: Session, proof: RoomProof, room: RoomSnapshot) {
  socket?.close();
  ended = null;
  partySession = session;
  party = { owner: ownerKey(session), proof, room, connection: "connecting" };
  const caps = knownCapabilities(session);
  // Hopper takes part in no party upgrades yet; next-episode preparation comes with the player.
  socket = connectRoomSocket(session, proof, onEvent, caps?.partyUpgrades ? { partyFeatures: { preparation: false } } : {});
  publish();
}

function onEvent(event: RoomEvent) {
  if (!party) return;
  switch (event.type) {
    case "opened":
      party = { ...party, connection: "open", notice: undefined };
      break;
    case "snapshot":
      if (event.room.roomId !== party.proof.roomId) return;
      party = { ...party, room: event.room };
      if (event.room.phase === "ended") { finish("ended"); return; }
      break;
    case "disconnected":
      party = { ...party, connection: "reconnecting" };
      break;
    case "error":
      party = { ...party, notice: event.message || undefined };
      break;
    case "malformed":
      void refreshRoom();
      return;
    case "room_closed":
      finish("ended");
      return;
    case "connection_replaced":
      finish("replaced");
      return;
    case "refused":
      finish(event.status === 409 || event.status === 404 ? "ended" : "lost");
      return;
    default:
      return;
  }
  publish();
}

function finish(reason: PartyEndReason) {
  if (!party) return;
  ended = { roomId: party.proof.roomId, reason };
  socket?.close();
  socket = null;
  party = null;
  partySession = null;
  publish();
}

/** Takes a room answer from the HTTP side, when it is still this party's room. */
function applyRoom(room: RoomSnapshot) {
  if (!party || room.roomId !== party.proof.roomId) return;
  party = { ...party, room };
  publish();
}

async function refreshRoom() {
  if (!party || !partySession) return;
  try {
    applyRoom(await getRoom(partySession, party.proof));
  } catch {
    // The socket's next snapshot covers it.
  }
}

/** Starts a party as host, with `stage` staged when given. Leaves any party this TV is in. */
export async function hostParty(session: Session, stage?: RoomSelection): Promise<void> {
  leaveParty();
  const entry = await createRoom(session, "host_pick");
  adopt(session, entry.proof, entry.room);
  if (stage) applyRoom(await stageSelection(session, entry.proof, stage));
}

/** Joins by an 8-character code. Leaves any party this TV is in. */
export async function joinParty(session: Session, code: string): Promise<void> {
  const entry = await joinRoom(session, { code });
  leaveParty();
  adopt(session, entry.proof, entry.room);
}

/** Leaves without ending the party for anyone else. */
export function leaveParty() {
  socket?.close();
  socket = null;
  const had = party !== null;
  party = null;
  partySession = null;
  if (had) publish();
}

/** Host: ends the party for everyone, then leaves. */
export async function endParty(): Promise<void> {
  const current = party;
  const session = partySession;
  if (!current || !session) return;
  try {
    await closeRoom(session, current.proof);
  } finally {
    leaveParty();
    // The server's room_closed may have come first; the host ended it, so there's nothing to explain.
    if (ended?.roomId === current.proof.roomId) {
      ended = null;
      publish();
    }
  }
}

/** Runs a room call with this party's proof and shows its answer. */
async function roomAction(call: (session: Session, proof: RoomProof) => Promise<RoomSnapshot>): Promise<void> {
  const current = party;
  const session = partySession;
  if (!current || !session) throw new Error("You're not in a Watch Party.");
  applyRoom(await call(session, current.proof));
}

export function stageTitle(selection: RoomSelection): Promise<void> {
  return roomAction((session, proof) => stageSelection(session, proof, selection));
}

export function startForEveryone(): Promise<void> {
  return roomAction(startPlayback);
}

export function returnEveryoneToLobby(): Promise<void> {
  return roomAction(stopPlayback);
}

export function setGuestPolicy(policy: GuestControlPolicy, guestsCanSeek?: boolean): Promise<void> {
  return roomAction((session, proof) => updatePolicy(session, proof, policy, guestsCanSeek));
}

/** A guest's lobby check-in. False when there is no open connection to send it on. */
export function setLobbyReady(ready: boolean): boolean {
  return socket?.send({ type: "lobby_ready", ready }) ?? false;
}

/** Leaves a party that belongs to another sign-in or profile than `session` (or to none). */
export function leavePartyUnlessOwnedBy(session: Session | null) {
  if (party && (!session || party.owner !== ownerKey(session))) leaveParty();
}


/** Reads a room resource with this party's proof. */
async function roomRead<T>(call: (session: Session, proof: RoomProof) => Promise<T>): Promise<T> {
  const current = party;
  const session = partySession;
  if (!current || !session) throw new Error("You're not in a Watch Party.");
  return call(session, current.proof);
}

/** The picker's shared rows (Continue Together, shared history, everyone's watchlists). */
export function readPickerRows(): Promise<RoomPicker> {
  return roomRead(getRoomPicker);
}

/** What each member in the room has watched of one title. */
export function readMemberStates(contentId: string): Promise<MemberStates> {
  return roomRead((session, proof) => getMemberStates(session, proof, [contentId]));
}

/** The room this TV is in, or null; for a screen to tell whether an answer is still current. */
export function currentRoomId(): string | null {
  return party?.proof.roomId ?? null;
}
