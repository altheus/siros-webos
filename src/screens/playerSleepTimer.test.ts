import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Session, SiloItem } from "../types";
import { SleepCarryScope } from "../core/sleepCarry";
import { PlayerScreen } from "./PlayerScreen";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const session = { serverUrl: "http://silo.test", accessToken: "t", userId: "u", profileId: "p", username: "u" } as unknown as Session;
const episode = (n: number): SiloItem => ({ Id: `e${n}`, Name: `Episode ${n}`, Type: "Episode", SeriesId: "s", SeriesName: "Show", ParentIndexNumber: 1, IndexNumber: n });

let root: Root;
let host: HTMLElement;
const onPlayNext = vi.fn();
const onShuffleAdvance = vi.fn();

beforeEach(() => {
  localStorage.clear();
  onPlayNext.mockClear();
  onShuffleAdvance.mockClear();
  vi.useFakeTimers();
  vi.stubGlobal("fetch", vi.fn(() => new Promise(() => undefined)));
  for (const method of ["play", "pause", "load"] as const) vi.spyOn(HTMLMediaElement.prototype, method).mockImplementation((() => Promise.resolve()) as never);
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); vi.useRealTimers(); });

let following: (next: SiloItem) => void;
const show = async ({ shuffle = false, late = false } = {}) => {
  const resolved = new Promise<SiloItem>(done => { following = done; });
  if (!late) following(episode(2));
  await act(async () => {
    root.render(createElement(PlayerScreen, {
      session, item: episode(1), onBack: vi.fn(), onPlayNext, onShuffleAdvance,
      resolveNextEpisode: () => resolved,
      ...(shuffle ? { shuffle: { id: "x", scopeLabel: "Show", next: episode(2) } } : {})
    }));
  });
};
const click = (selector: string, text?: string) => act(async () => {
  Array.from(host.querySelectorAll<HTMLElement>(selector)).find(el => text == null || el.textContent?.startsWith(text))!.click();
});
const setSleepTimer = async () => {
  await click("button[aria-label='Playback']");
  await click("button", "Sleep timer");
  await click("button", "15m");
};
// A second at a time, so React renders between ticks as it does on a TV.
const wait = async (seconds: number) => {
  for (let second = 0; second < seconds; second++) await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
};
/** Move the clock on without ticking through it: the timer reads the time. */
const skip = (seconds: number) => vi.setSystemTime(Date.now() + seconds * 1000);
const media = (type: "ended" | "play") => act(async () => { host.querySelector("video")!.dispatchEvent(new Event(type)); });
const count = () => host.querySelector(".player-next-up-count");

describe("the sleep timer and Up Next (#525)", () => {
  it.each([["the next episode", false], ["a shuffle", true]])("stops a countdown running after the end: %s", async (_name, shuffle) => {
    await show({ shuffle });
    await setSleepTimer();
    skip(15 * 60 - 4);
    await media("ended");
    expect(count()).not.toBeNull();
    await wait(30);
    expect(onPlayNext).not.toHaveBeenCalled();
    expect(onShuffleAdvance).not.toHaveBeenCalled();
    // The card stays for the viewer to choose.
    expect(count()).toBeNull();
    expect(host.querySelector(".player-next-up")).not.toBeNull();
  });

  it("starts no countdown on a card that arrives after it ran out", async () => {
    await show({ late: true });
    await setSleepTimer();
    await media("ended");
    skip(15 * 60);
    await wait(2);
    await act(async () => following(episode(2)));
    await wait(30);
    expect(host.querySelector(".player-next-up")).not.toBeNull();
    expect(count()).toBeNull();
    expect(onPlayNext).not.toHaveBeenCalled();
  });

  it("counts again once playback has resumed", async () => {
    await show();
    await setSleepTimer();
    skip(15 * 60);
    await wait(2);
    await media("play");
    await media("ended");
    await wait(30);
    expect(onPlayNext).toHaveBeenCalled();
  });
});

describe("the sleep timer and the next title (#534)", () => {
  const onBack = vi.fn();
  const onPlayOnDeck = vi.fn();
  beforeEach(() => { onBack.mockClear(); onPlayOnDeck.mockClear(); });
  afterEach(() => { vi.mocked(Date.now).mockRestore?.(); });

  /** The player as App draws it: a new one for each title, under the one scope. */
  const draw = async (n: number, { launch, party = false }: { launch?: number; party?: boolean } = {}) => {
    await act(async () => {
      root.render(createElement(SleepCarryScope, { launch, children: createElement(PlayerScreen, {
        key: `${n}:${launch ?? 0}`, session, item: episode(n), onBack, onPlayNext, onPlayOnDeck,
        resolveNextEpisode: () => Promise.resolve(episode(n + 1)),
        ...(party ? { party: { roomId: "r", revision: n, fileId: 1 } } : {})
      }) }));
    });
  };
  /** Anything but the player on screen. */
  const leave = () => act(async () => { root.render(createElement("div")); });
  const chip = () => host.querySelector(".player-sleep-chip")?.textContent ?? null;

  it("keeps counting in the next title's player", async () => {
    await draw(1);
    await setSleepTimer();
    await wait(60);
    await draw(2);
    expect(chip()).toBe("14:00");
    await draw(3, { launch: 7 });
    expect(chip()).toBe("14:00");
  });

  it("starts the next player paused when it ran out on the way there", async () => {
    await draw(1);
    await setSleepTimer();
    skip(15 * 60);
    await draw(2);
    expect(chip()).toBeNull();
    // As a card that would count down does after it has run out.
    await media("ended");
    await wait(30);
    expect(host.querySelector(".player-next-up")).not.toBeNull();
    expect(count()).toBeNull();
    expect(onPlayNext).not.toHaveBeenCalled();
  });

  it("is done with once the viewer picks something after it ran out", async () => {
    await draw(1);
    await setSleepTimer();
    skip(15 * 60);
    await wait(2);
    await media("ended");
    await click(".player-next-up button", "Play Next Up");
    expect(onPlayNext).toHaveBeenCalled();
    await draw(2);
    await media("ended");
    expect(count()).not.toBeNull();
  });

  it("lets a phone's launch after it ran out play", async () => {
    await draw(1);
    await setSleepTimer();
    skip(15 * 60);
    await wait(2);
    await draw(2, { launch: 7 });
    await media("ended");
    expect(count()).not.toBeNull();
  });

  /** A server that plans the file as it is, so the player loads a stream. */
  const planning = () => vi.stubGlobal("fetch", vi.fn((url: RequestInfo | URL) => {
    const path = String(url);
    const body = /\/watch\/e\d+/.test(path) ? { content_id: "e", title: "E", versions: [{ file_id: 1, duration: 1500, resolution: "1080p", codec_video: "h264", codec_audio: "aac", audio_tracks: [], subtitle_tracks: [] }] }
      : path.includes("/playback/capabilities") ? { installation_id: "i", features: [] }
      : path.includes("/playback/start") ? { outcome: "playable", playback_plan: { plan_id: "plan", session_id: "session", plan_attempt_key: "key", selected_tracks: {}, available_qualities: [], timeline: { player_start_seconds: 0, timeline_offset_seconds: 0 }, stream: { url: "/file.mp4", protocol: "http" }, subtitle: { inventory: [] }, source: {} } }
      // The last title's stop, which the next start waits for.
      : /\/playback\/session$/.test(path) ? {}
      : null;
    return body ? Promise.resolve(new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } })) : new Promise(() => undefined);
  }));
  /** The TV's player reports the stream ready, which is when Hopper plays it. Returns whether it did. */
  const playsWhenReady = async () => {
    const video = () => host.querySelector("video")!;
    // Up to 3 s: a start waits for earlier stops (stopsSettled), and other tests' never answer.
    for (let turn = 0; turn < 50 && !video().onloadedmetadata; turn++) await act(async () => { await new Promise(done => setTimeout(done, 100)); });
    expect(video().onloadedmetadata).not.toBeNull();
    const play = vi.mocked(HTMLMediaElement.prototype.play);
    play.mockClear();
    await act(async () => { video().onloadedmetadata!(new Event("loadedmetadata")); });
    return play.mock.calls.length > 0;
  };

  // Titles of their own: the tests above leave their /watch reads unanswered and cached.
  it.each([["plays", 0, true, 20], ["stays paused once the timer has run out", 15 * 60, false, 30]])("the next title's stream %s", async (_name, asleep, plays, first) => {
    // Real timers: the server's answers take real turns of the event loop.
    vi.useRealTimers();
    planning();
    await draw(first);
    await setSleepTimer();
    const later = Date.now() + asleep * 1000;
    vi.spyOn(Date, "now").mockReturnValue(later);
    await draw(first + 1);
    expect(await playsWhenReady()).toBe(plays);
  }, 10_000);

  it("leaves a Watch Party's next player when it has run out", async () => {
    await draw(1);
    await setSleepTimer();
    skip(15 * 60);
    await draw(2, { party: true });
    expect(onBack).toHaveBeenCalled();
  });

  it("is gone once the viewer has left the player", async () => {
    await draw(1);
    await setSleepTimer();
    await leave();
    await draw(1);
    expect(chip()).toBeNull();
  });
});
