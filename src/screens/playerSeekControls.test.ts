import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Session, SiloItem } from "../types";
import { PlayerScreen } from "./PlayerScreen";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// The real player with a server that answers /watch and nothing else: seeking along the bar needs only the file.
const session = { serverUrl: "http://silo.test", accessToken: "t", userId: "u", profileId: "p", username: "u" } as unknown as Session;
const film: SiloItem = { Id: "m1", Name: "A Film", Type: "Movie" };
const watch = { content_id: "m1", title: "A Film", versions: [{ file_id: 1, duration: 6000, resolution: "1080p", codec_video: "h264", codec_audio: "aac", audio_tracks: [{ index: 0, language: "eng", codec: "aac" }], subtitle_tracks: [] }] };

let root: Root;
let host: HTMLElement;

/** The real player, its file read and the clock faked from then on. */
async function open(item: SiloItem = film, props: Partial<Parameters<typeof PlayerScreen>[0]> = {}) {
  localStorage.clear();
  vi.stubGlobal("CSS", { escape: (value: string) => value });
  vi.stubGlobal("fetch", vi.fn((url: RequestInfo | URL) => /\/watch\/m1(\?|$)/.test(String(url)) ? Promise.resolve(new Response(JSON.stringify(watch), { status: 200, headers: { "content-type": "application/json" } })) : new Promise(() => undefined)));
  for (const method of ["play", "pause", "load"] as const) vi.spyOn(HTMLMediaElement.prototype, method).mockImplementation((() => Promise.resolve()) as never);
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  await act(async () => { root.render(createElement(PlayerScreen, { session, item, onBack: () => undefined, ...props })); });
  await vi.waitFor(() => expect(host.querySelector("[aria-label^='Playback']")).not.toBeNull());
  vi.useFakeTimers();
}
afterEach(async () => { vi.useRealTimers(); await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

const scrubber = () => host.querySelector<HTMLElement>(".player-scrubber")!;
const controlsUp = () => host.querySelector(".player-chrome")!.classList.contains("visible");
const press = (type: "keydown" | "keyup", key: string, repeat = false) => act(async () => {
  (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent(type, { key, repeat, bubbles: true, cancelable: true }));
});
const wait = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const video = () => host.querySelector("video")!;
const scanning = () => host.querySelector(".auto-seek-chip") != null;
/** Plays, then holds Right on the timeline until it scans, and lets go. */
async function startSeek() {
  await act(async () => { video().dispatchEvent(new Event("playing")); });
  await act(async () => { scrubber().focus(); });
  await press("keydown", "ArrowRight");
  await press("keydown", "ArrowRight", true);
  await press("keyup", "ArrowRight");
  expect(scanning()).toBe(true);
}

describe("controls during a seek along the bar", () => {
  it("stay up until the seek ends, then hide", async () => {
    await open();
    await startSeek();
    await wait(20_000);
    expect(controlsUp()).toBe(true);
    await press("keydown", "Enter");
    await press("keyup", "Enter");
    await wait(20_000);
    expect(controlsUp()).toBe(false);
  });
});

describe("what ends a seek along the bar", () => {
  it("the episode ending, which leaves Up Next without the controls under it", async () => {
    const episode: SiloItem = { Id: "m1", Name: "One", Type: "Episode" };
    const next: SiloItem = { Id: "m2", Name: "Two", Type: "Episode" };
    await open(episode, { resolveNextEpisode: () => Promise.resolve(next) });
    await startSeek();
    await act(async () => { video().dispatchEvent(new Event("ended")); });
    expect(host.querySelector(".player-next-up")).not.toBeNull();
    expect(scanning()).toBe(false);
    expect(controlsUp()).toBe(false);
  });

  it("the Up next button", async () => {
    const episode: SiloItem = { Id: "m1", Name: "One", Type: "Episode" };
    await open(episode, { resolveNextEpisode: () => Promise.resolve({ Id: "m2", Name: "Two", Type: "Episode" }) });
    await startSeek();
    await act(async () => { host.querySelector<HTMLElement>("[aria-label='Up Next']")!.click(); });
    expect(scanning()).toBe(false);
    expect(controlsUp()).toBe(false);
  });

  it("the film ending, before the page after it is up", async () => {
    await open(film, { onPlayOnDeck: () => undefined, onOpenTitle: () => undefined });
    await startSeek();
    await act(async () => { video().dispatchEvent(new Event("ended")); });
    expect(scanning()).toBe(false);
    expect(controlsUp()).toBe(false);
  });

  it("a click on the bar", async () => {
    await open();
    await startSeek();
    const bar = host.querySelector<HTMLElement>(".scrub-bar")!;
    vi.spyOn(bar, "getBoundingClientRect").mockReturnValue({ left: 0, width: 1000 } as DOMRect);
    await act(async () => { bar.dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: 500 })); });
    expect(scanning()).toBe(false);
  });

  it.each(["MediaRewind", "MediaFastForward"])("the remote's %s key", async key => {
    await open();
    await startSeek();
    await press("keydown", key);
    await press("keyup", key);
    expect(scanning()).toBe(false);
  });
});

describe("a seek held with the controls hidden", () => {
  const chrome = () => host.querySelector<HTMLElement>(".player-chrome")!;
  async function hold() {
    await open();
    await act(async () => { video().dispatchEvent(new Event("playing")); });
    await act(async () => { host.querySelector<HTMLElement>("[aria-label^='Playback'].transport-button")!.focus(); });
    // Any key arms the auto-hide.
    await press("keydown", "Shift");
    await wait(20_000);
    expect(controlsUp()).toBe(false);
    await press("keydown", "ArrowRight");
    await wait(1000);
  }

  it("shows the player's own timeline alone, and hides it again on release", async () => {
    await hold();
    const focused = document.activeElement;
    expect(controlsUp()).toBe(true);
    expect(chrome().dataset.timelineOnly).toBe("true");
    expect(scanning()).toBe(true);
    await press("keyup", "ArrowRight");
    expect(controlsUp()).toBe(false);
    expect(scanning()).toBe(false);
    // Still marked as it fades out, so the title and buttons don't flash in.
    expect(chrome().dataset.timelineOnly).toBe("true");
    expect(document.activeElement).toBe(focused);
    await press("keydown", "ArrowUp");
    expect(controlsUp()).toBe(true);
    expect(chrome().dataset.timelineOnly).toBeUndefined();
  });

  it("is cancelled by Back, leaving the controls hidden", async () => {
    await hold();
    await press("keydown", "Escape");
    expect(controlsUp()).toBe(false);
    expect(scanning()).toBe(false);
  });
});
