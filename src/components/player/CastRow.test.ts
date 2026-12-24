import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadPlayerTitle } from "../../core/playerTitle";
import type { Session, SiloItem } from "../../types";
import { CastRow, moveInCast } from "./CastRow";

vi.mock("../../core/playerTitle", () => ({ loadPlayerTitle: vi.fn() }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const focused = () => document.activeElement?.textContent;
const pane = () => document.querySelector<HTMLElement>("[data-hud-pane]")!;

beforeEach(() => {
  document.body.innerHTML = `<div data-hud-pane="Info" tabindex="-1"><div class="detail-cast-track player-cast-track" data-slide="true"><div class="rail-strip">${["A", "B", "C"].map(name => `<div class="detail-cast-card" tabindex="-1">${name}</div>`).join("")}</div></div></div>`;
  pane().focus();
});
afterEach(() => { document.body.innerHTML = ""; });

describe("the arrows in Info's cast (#453)", () => {
  it("goes down to the first person, along the row, and stops at its ends", () => {
    moveInCast("ArrowDown", false);
    expect(focused()).toBe("A");
    moveInCast("ArrowLeft", false);
    expect(focused()).toBe("A");
    // A held key keeps moving along the row.
    moveInCast("ArrowRight", false);
    moveInCast("ArrowRight", true);
    moveInCast("ArrowRight", true);
    expect(focused()).toBe("C");
  });

  it("goes up to the text, and back to the person it left", () => {
    moveInCast("ArrowDown", false);
    moveInCast("ArrowRight", false);
    moveInCast("ArrowUp", false);
    expect(document.activeElement).toBe(pane());
    moveInCast("ArrowDown", true);
    expect(document.activeElement).toBe(pane());
    moveInCast("ArrowDown", false);
    expect(focused()).toBe("B");
  });

  it("leaves the arrows alone when there is no cast", () => {
    document.querySelector(".player-cast-track")!.remove();
    expect(moveInCast("ArrowDown", false)).toBe(false);
  });
});

describe("the row's place in Info", () => {
  const item: SiloItem = { Id: "m1", Name: "A Film", Type: "Movie" };
  it.each([
    ["while the cast is read", () => new Promise<never>(() => undefined)],
    ["with nobody in the cast", () => Promise.resolve({ cast: [] })],
    ["when the read fails", () => Promise.reject(new Error("no answer"))]
  ])("is kept, empty, %s", async (_name, read) => {
    vi.mocked(loadPlayerTitle).mockImplementation(read as never);
    const host = document.body.appendChild(document.createElement("div"));
    const root = createRoot(host);
    await act(async () => { root.render(createElement(CastRow, { session: {} as Session, item })); });
    expect(host.querySelector(".player-cast")).not.toBeNull();
    expect(host.textContent).toBe("");
    await act(async () => root.unmount());
  });
});
