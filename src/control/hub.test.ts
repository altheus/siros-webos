import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { allowPhone } from "../core/allowedPhones";
import * as service from "../platform/remoteControl";
import type { Session } from "../types";
import { registerRemotePlayer, remoteStateChanged, startRemoteControl, stopRemoteControl } from "./hub";
import { serverIdOf, type Envelope, type RemoteSnapshot } from "./protocol";

vi.mock("../platform/remoteControl", () => ({
  remoteControlAvailable: () => true,
  startControlService: vi.fn(async () => 1),
  subscribeControlEvents: vi.fn(() => () => undefined),
  updateControlService: vi.fn(async () => undefined),
  sendControlMessage: vi.fn(async () => undefined),
  closeControlConnection: vi.fn(async () => undefined),
  stopControlService: vi.fn(async () => undefined)
}));
vi.mock("../platform/luna", () => ({ lunaAvailable: () => false, lunaCall: vi.fn(async () => null) }));
vi.mock("../api/silo", async original => ({ ...await original<object>(), getServerIdentity: vi.fn(async () => "") }));

const session = { serverUrl: "http://silo.test", accessToken: "t", userId: "u", profileId: "p", username: "u" } as unknown as Session;
const snapshot: RemoteSnapshot = {
  contentId: "m1", sessionId: "s1", title: "A Film", currentTime: 100, duration: 100, isPlaying: false, isLoading: false, isBuffering: false,
  audioTracks: [], subtitleTracks: [], qualityOptions: [], activeQualityId: "auto", isQualitySwitching: false, playbackSpeed: 1, isMuted: false, hasNextEpisode: false
};

let over = false;
const command = vi.fn(() => ({ ok: true as const }));
let unregister = () => undefined as void;
const sent = () => vi.mocked(service.sendControlMessage).mock.calls.map(call => call[1] as Envelope & { state?: { contentId: string | null }; error?: { code: string } });
const lastState = () => sent().filter(message => message.type === "state").pop()!.state!;
const playingFlag = () => vi.mocked(service.updateControlService).mock.calls.pop()![0].txt!.find(entry => entry.startsWith("playing="));
let receive: (message: unknown) => void;

beforeEach(async () => {
  localStorage.clear();
  vi.clearAllMocks();
  over = false;
  allowPhone("phone", "Phone");
  startRemoteControl({ getSession: () => session, profile: { id: "p", name: "Alex" }, onLaunch: async () => undefined, onBorrowedExpired: () => undefined, onNotice: () => undefined });
  await vi.waitFor(() => expect(service.startControlService).toHaveBeenCalled());
  await Promise.resolve();
  const onEvent = vi.mocked(service.subscribeControlEvents).mock.calls[0][0];
  receive = message => onEvent({ type: "message", id: "c1", message } as never);
  unregister = registerRemotePlayer("m1", { snapshot: () => snapshot, command, finished: () => over }, session);
  onEvent({ type: "connected", id: "c1" } as never);
  receive({ type: "hello", v: 2, hello: { role: "phone", deviceName: "Phone", deviceId: "phone", serverId: serverIdOf(session.serverUrl), supportedVersions: [2], features: ["replace_confirmation"] } });
});
afterEach(() => { unregister(); stopRemoteControl(); });

const film = () => { over = true; remoteStateChanged(); };
const control = (name: string) => receive({ type: "control", v: 2, control: { name } });
const offer = () => receive({ type: "handoff_offer", v: 2, handoffOffer: { requestId: "r1", serverId: serverIdOf(session.serverUrl), serverURL: session.serverUrl, profileId: "other" } });

describe("a film that has ended with its page still up (#497)", () => {
  it("is reported while it plays, and as nothing playing once it has ended", () => {
    expect(lastState().contentId).toBe("m1");
    film();
    expect(lastState().contentId).toBeNull();
    expect(playingFlag()).toBe("playing=0");
  });

  it("answers as with nothing playing, but lets Stop close the page", () => {
    film();
    control("play");
    expect(sent().pop()!.error?.code).toBe("player_not_ready");
    expect(command).not.toHaveBeenCalled();
    control("stop");
    expect(command).toHaveBeenCalledWith(expect.objectContaining({ name: "stop" }));
  });

  it("doesn't send the film again when Stop closes the page", () => {
    film();
    vi.mocked(service.sendControlMessage).mockClear();
    // Leaving clears the player's finished flag before it unmounts.
    command.mockImplementationOnce(() => { over = false; return { ok: true as const }; });
    control("stop");
    expect(sent().filter(message => message.type === "state")).toEqual([]);
  });

  it("asks no other profile to confirm replacing it", () => {
    const asked = () => sent().filter(message => (message as { handoffCancel?: { reason: string } }).handoffCancel?.reason === "replace_confirmation_required").length;
    offer();
    expect(asked()).toBe(1);
    vi.mocked(service.sendControlMessage).mockClear();
    film();
    offer();
    expect(asked()).toBe(0);
  });
});
