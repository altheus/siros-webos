import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { installSpatialNavigation } from "../navigation/spatial";
import { SettingsScreen } from "./SettingsScreen";

vi.mock("../components/LicensesDialog", () => ({ LicensesDialog: () => null }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const KEYS = ["ui.theme_music_enabled", "ui.theme_music_loop"];
const OBJECT_KEYS = ["ui.card_presentation", "playback.subtitle_appearance"];
let root: Root;
let host: HTMLElement;
let writes: unknown[];
let uninstall: () => void;
/** While set, a save is not answered until `answer` is called. */
let hold = false;
let answer: () => void;

beforeEach(async () => {
  writes = [];
  hold = false;
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  // jsdom lays nothing out; spatial navigation skips what has no offsetParent.
  vi.spyOn(HTMLElement.prototype, "offsetParent", "get").mockImplementation(function (this: HTMLElement) { return this.parentElement; });
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (init?.method && init.method !== "GET") {
      writes.push(init.body);
      if (hold) await new Promise<void>(resolve => { answer = resolve; });
    }
    const body = url.includes("/settings/contract") ? { revision: 20, option_sets: {}, definitions: [...KEYS.map(key => ({ key, label: key, value_schema: { type: "boolean" } })), ...OBJECT_KEYS.map(key => ({ key, label: key, value_schema: { type: "object" } }))] }
      : url.includes("/settings/values/effective") ? { items: [{ key: KEYS[0], value: true }, { key: KEYS[1], value: false }] }
      : {};
    return new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
  }));
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  const session = { serverUrl: "https://silo.test", accessToken: "a", userId: "1", username: "viewer", profileId: "p" };
  const nothing = () => undefined;
  await act(async () => { root.render(createElement(SettingsScreen, { session, onSignOut: nothing, onSignOutAccount: nothing, onChangeAccount: nothing, onChangeServer: nothing, onSwitchProfile: nothing })); });
  uninstall = installSpatialNavigation();
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 50)); });
  await act(async () => { host.querySelector<HTMLElement>("[data-settings-category='appearance']")!.focus(); });
});
afterEach(async () => { uninstall(); await act(async () => root.unmount()); host.remove(); localStorage.clear(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const row = () => host.querySelector<HTMLElement>("[data-setting-key='theme-music']")!;
const chosen = () => row().querySelector(".is-selected")!.textContent;
async function press(key: string) {
  await act(async () => { document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })); });
}

describe("a row of pills in Settings", () => {
  it("is left alone by Right, which stays on the row", async () => {
    row().focus();
    await press("ArrowRight");
    expect(chosen()).toBe("Once");
    expect(document.activeElement).toBe(row());
    expect(writes).toEqual([]);
  });

  it("is left alone by Left, which goes back to the category rail", async () => {
    row().focus();
    await press("ArrowLeft");
    expect(chosen()).toBe("Once");
    expect(document.activeElement?.getAttribute("data-settings-category")).toBe("appearance");
    expect(writes).toEqual([]);
  });

  it("steps forward and wraps on OK", async () => {
    const seen = [];
    for (let presses = 0; presses < 3; presses += 1) {
      await act(async () => { row().click(); await new Promise(resolve => setTimeout(resolve, 0)); });
      seen.push(chosen());
    }
    expect(seen).toEqual(["Loop", "Off", "Once"]);
  });
});

const find = (key: string) => host.querySelector<HTMLElement>(`[data-setting-key='${key}']`)!;
const settle = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 50)); });

/** Presses OK on `key`'s row with the save held, moves to `to`, then lets the server answer. */
async function movedWhileSaving(key: string, to: () => HTMLElement) {
  hold = true;
  await act(async () => { find(key).focus(); find(key).click(); });
  await act(async () => { to().focus(); });
  expect(writes).toHaveLength(1);
  await act(async () => { answer(); });
  await settle();
}

describe("a save that answers after the viewer has moved on", () => {
  it("leaves focus where it is after Poster Size", async () => {
    await movedWhileSaving("poster-size", row);
    expect(document.activeElement).toBe(row());
  });

  it("leaves focus where it is after a subtitle pill", async () => {
    const category = () => host.querySelector<HTMLElement>("[data-settings-category='subtitles']")!;
    await act(async () => { category().focus(); });
    await movedWhileSaving("subtitle-appearance-fontSize", category);
    expect(document.activeElement).toBe(category());
  });

  it("has a picker's row focused before the answer", async () => {
    await act(async () => { host.querySelector<HTMLElement>("[data-settings-category='subtitles']")!.focus(); });
    await act(async () => { find("subtitle-appearance-fontColor").click(); });
    hold = true;
    await act(async () => { host.querySelector<HTMLElement>(".settings-picker button:not(.is-selected)")!.click(); });
    await settle();
    expect(writes).toHaveLength(1);
    expect(document.activeElement).toBe(find("subtitle-appearance-fontColor"));
    await act(async () => { answer(); });
  });
});
