import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Session, SiloItem } from "../types";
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
