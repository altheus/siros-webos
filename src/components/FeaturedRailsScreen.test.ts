// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FeaturedRailsScreen } from "./FeaturedRailsScreen";
import type { HomeRail, Session } from "../types";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const session = { serverUrl: "https://silo.example.com", accessToken: "a", userId: "u", username: "", profileId: "p" } as Session;
const rails: HomeRail[] = Array.from({ length: 8 }, (_, row) => ({
  id: `r${row}`, title: `Row ${row}`, items: Array.from({ length: 6 }, (_, index) => ({ Id: `${row}-${index}`, Name: `Title ${row}-${index}`, Type: "Movie" }))
}));

/** Indexes of the rows that render real cards. */
const builtRows = () => Array.from(document.querySelectorAll(".media-rail"))
  .map((rail, index) => rail.querySelector("button.media-card") ? index : -1).filter(index => index >= 0);

async function show() {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  await act(async () => { root.render(createElement(FeaturedRailsScreen, { rails, session, onOpen: () => undefined, errorTitle: "", onRetry: () => undefined, retrying: false, emptyTitle: "", emptyDescription: "" })); });
  return () => act(async () => { root.unmount(); });
}

describe("rows built on a launch (#424)", () => {
  afterEach(() => { vi.useRealTimers(); document.body.innerHTML = ""; });

  it("builds the rows on screen while the splash is up, and the rest after it has gone", async () => {
    vi.useFakeTimers();
    document.body.innerHTML = "<div id=\"boot-splash\"></div>";
    const unmount = await show();
    expect(builtRows()).toEqual([0, 1]);
    await act(async () => { document.querySelector<HTMLElement>("button.media-card")!.focus(); await vi.advanceTimersByTimeAsync(2000); });
    expect(builtRows()).toEqual([0, 1]);

    document.getElementById("boot-splash")!.remove();
    await act(async () => { window.dispatchEvent(new Event("boot-splash-gone")); });
    expect(builtRows()).toEqual([0, 1]);
    await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    expect(builtRows()).toEqual([0, 1, 2, 3, 4]);
    await unmount();
  });

  it("builds the whole idle range at once when there is no splash", async () => {
    const unmount = await show();
    expect(builtRows()).toEqual([0, 1, 2, 3, 4]);
    await unmount();
  });
});
