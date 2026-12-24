import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { registerRemotePlayer, remoteStateChanged } from "../control/hub";
import { ENDED_PAGE_IDLE_MS } from "../components/player/useFilmEnding";
import type { Session, SiloItem } from "../types";
import { PlayerScreen } from "./PlayerScreen";

vi.mock("../control/hub", async original => ({ ...await original<object>(), registerRemotePlayer: vi.fn(() => () => undefined), remoteStateChanged: vi.fn() }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// The real player with a server that offers one similar title, which is enough for the page after a film.
const session = { serverUrl: "http://silo.test", accessToken: "t", userId: "u", profileId: "p", username: "u" } as unknown as Session;
const film: SiloItem = { Id: "m1", Name: "A Film", Type: "Movie" };
const json = (body: unknown) => Promise.resolve(new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } }));

let root: Root;
let host: HTMLElement;
const onEnded = vi.fn();

beforeEach(async () => {
  localStorage.clear();
  onEnded.mockClear();
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.stubGlobal("CSS", { escape: (value: string) => value });
  vi.stubGlobal("fetch", vi.fn((url: RequestInfo | URL) => {
    const address = String(url);
    if (address.includes("/settings/values/effective")) return json({ items: [] });
    if (address.includes("/markers/items/")) return json({ marker_segments: [{ kind: "intro", start_seconds: 0, end_seconds: 60 }] });
    if (address.includes("/recommendations/similar/")) return json({ items: [{ content_id: "m2", title: "Another", type: "movie" }] });
    if (address.includes("/box-set")) return json({});
    if (address.includes("/catalog/items/m1")) return json({ content_id: "m1", title: "A Film", type: "movie" });
    return new Promise(() => undefined);
  }));
  for (const method of ["play", "pause", "load"] as const) vi.spyOn(HTMLMediaElement.prototype, method).mockImplementation((() => Promise.resolve()) as never);
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  await act(async () => { root.render(createElement(PlayerScreen, { session, item: film, onBack: () => undefined, onEnded, onPlayOnDeck: () => undefined, onOpenTitle: () => undefined })); });
  await act(async () => { host.querySelector("video")!.dispatchEvent(new Event("ended")); });
  await vi.waitFor(() => expect(host.querySelector(".player-ending")).not.toBeNull());
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); vi.useRealTimers(); });

const idle = (ms: number) => act(async () => { vi.advanceTimersByTime(ms); });
const press = (key: string, keyCode = 0) => act(async () => {
  for (const type of ["keydown", "keyup"]) (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent(type, { key, keyCode, bubbles: true, cancelable: true }));
});

describe("the page after a film", () => {
  it("leaves as Exit Playback does once it has been left alone", async () => {
    await idle(ENDED_PAGE_IDLE_MS - 1000);
    expect(onEnded).not.toHaveBeenCalled();
    await idle(2000);
    expect(onEnded).toHaveBeenCalledTimes(1);
    await idle(ENDED_PAGE_IDLE_MS);
    expect(onEnded).toHaveBeenCalledTimes(1);
  });

  it.each([["a key", () => press("ArrowRight")], ["the pointer", () => act(async () => { window.dispatchEvent(new Event("pointermove")); })]])("waits again after %s", async (_name, activity) => {
    await idle(ENDED_PAGE_IDLE_MS - 1000);
    await activity();
    await idle(ENDED_PAGE_IDLE_MS - 1000);
    expect(onEnded).not.toHaveBeenCalled();
    await idle(2000);
    expect(onEnded).toHaveBeenCalledTimes(1);
  });

  it.each([["Rewind", 412], ["Fast Forward", 417]])("keeps focus on the page at %s", async (_name, keyCode) => {
    const focused = document.activeElement;
    expect(focused?.closest(".player-ending")).not.toBeNull();
    await press("Unidentified", keyCode);
    expect(document.activeElement).toBe(focused);
  });
});

describe("the phone remote and the page after a film (#497)", () => {
  it("is told the film is over, and can still close the page", async () => {
    const remote = vi.mocked(registerRemotePlayer).mock.calls.slice(-1)[0][1];
    expect(remote.finished?.()).toBe(true);
    expect(remoteStateChanged).toHaveBeenCalled();
    await act(async () => { remote.command({ name: "stop" }); });
    expect(onEnded).toHaveBeenCalledTimes(1);
    // This player stays mounted, as it does for the moment before the app has left it.
    expect(remote.finished?.()).toBe(true);
  });

  it("stays over after the five-minute exit", async () => {
    const remote = vi.mocked(registerRemotePlayer).mock.calls.slice(-1)[0][1];
    await idle(ENDED_PAGE_IDLE_MS + 1000);
    expect(onEnded).toHaveBeenCalledTimes(1);
    expect(remote.finished?.()).toBe(true);
  });
});

describe("the Stop key on the page after a film (#497)", () => {
  it("leaves", async () => {
    await press("MediaStop", 413);
    expect(onEnded).toHaveBeenCalledTimes(1);
  });
});

describe("a skip pill under the page after a film", () => {
  it("isn't drawn and can't take focus", async () => {
    const focused = document.activeElement;
    const video = host.querySelector("video")!;
    video.currentTime = 10;
    await act(async () => { video.dispatchEvent(new Event("timeupdate")); });
    await idle(100);
    expect(host.querySelector(".skip-pill")).toBeNull();
    expect(document.activeElement).toBe(focused);
  });
});
