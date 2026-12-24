import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { installSpatialNavigation } from "../navigation/spatial";
import { SettingsScreen } from "./SettingsScreen";

vi.mock("../components/LicensesDialog", () => ({ LicensesDialog: () => null }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const KEYS = ["ui.theme_music_enabled", "ui.theme_music_loop"];
let root: Root;
let host: HTMLElement;
let writes: unknown[];
let uninstall: () => void;

beforeEach(async () => {
  writes = [];
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  // jsdom lays nothing out; spatial navigation skips what has no offsetParent.
  vi.spyOn(HTMLElement.prototype, "offsetParent", "get").mockImplementation(function (this: HTMLElement) { return this.parentElement; });
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (init?.method && init.method !== "GET") writes.push(init.body);
    const body = url.includes("/settings/contract") ? { revision: 20, option_sets: {}, definitions: KEYS.map(key => ({ key, label: key, value_schema: { type: "boolean" } })) }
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
