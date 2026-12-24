import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Session, SiloItem } from "../types";
import { PlayerScreen } from "./PlayerScreen";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// The real player with a server that answers /watch and nothing else: seeking along the bar needs only the file.
const session = { serverUrl: "http://silo.test", accessToken: "t", userId: "u", profileId: "p", username: "u" } as unknown as Session;
const film: SiloItem = { Id: "m1", Name: "A Film", Type: "Movie" };
const watch = { content_id: "m1", title: "A Film", versions: [{ file_id: 1, duration: 6000, resolution: "1080p", codec_video: "h264", codec_audio: "aac", audio_tracks: [{ index: 0, language: "eng", codec: "aac" }], subtitle_tracks: [] }] };

let root: Root;
let host: HTMLElement;

beforeEach(async () => {
  localStorage.clear();
  vi.stubGlobal("CSS", { escape: (value: string) => value });
  vi.stubGlobal("fetch", vi.fn((url: RequestInfo | URL) => /\/watch\/m1(\?|$)/.test(String(url)) ? Promise.resolve(new Response(JSON.stringify(watch), { status: 200, headers: { "content-type": "application/json" } })) : new Promise(() => undefined)));
  for (const method of ["play", "pause", "load"] as const) vi.spyOn(HTMLMediaElement.prototype, method).mockImplementation((() => Promise.resolve()) as never);
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  await act(async () => { root.render(createElement(PlayerScreen, { session, item: film, onBack: () => undefined })); });
  await vi.waitFor(() => expect(host.querySelector("[aria-label^='Playback']")).not.toBeNull());
  vi.useFakeTimers();
});
afterEach(async () => { vi.useRealTimers(); await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

const scrubber = () => host.querySelector<HTMLElement>(".player-scrubber")!;
const controlsUp = () => host.querySelector(".player-chrome")!.classList.contains("visible");
const press = (type: "keydown" | "keyup", key: string, repeat = false) => act(async () => {
  (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent(type, { key, repeat, bubbles: true, cancelable: true }));
});
const wait = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

describe("controls during a seek along the bar", () => {
  it("stay up until the seek ends, then hide", async () => {
    await act(async () => { host.querySelector("video")!.dispatchEvent(new Event("playing")); });
    await act(async () => { scrubber().focus(); });
    await press("keydown", "ArrowRight");
    await press("keydown", "ArrowRight", true);
    await press("keyup", "ArrowRight");
    await wait(20_000);
    expect(controlsUp()).toBe(true);
    await press("keydown", "Enter");
    await press("keyup", "Enter");
    await wait(20_000);
    expect(controlsUp()).toBe(false);
  });
});
