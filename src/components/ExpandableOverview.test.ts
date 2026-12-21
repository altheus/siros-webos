import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ExpandableOverview } from "./ExpandableOverview";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// jsdom lays nothing out: a line holds ten characters and three lines show.
const LINE = 10;
let root: Root;
let host: HTMLElement;
beforeEach(() => {
  vi.spyOn(Element.prototype, "scrollHeight", "get").mockImplementation(function (this: Element) { return Math.ceil((this.textContent ?? "").length / LINE) * 30; });
  vi.spyOn(Element.prototype, "clientHeight", "get").mockImplementation(function (this: Element) { return Math.min(3, Math.ceil((this.textContent ?? "").length / LINE)) * 30; });
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.restoreAllMocks(); });

const show = (props: { text: string; preview?: string }) => act(async () => { root.render(createElement(ExpandableOverview, { className: "details-overview", ...props })); });
const stop = () => host.querySelector<HTMLElement>(".overview-button[data-tv-focusable]");
const frame = () => act(async () => { await new Promise(resolve => requestAnimationFrame(resolve)); });

describe("the overview is a focus stop only when it is cut off (#325)", () => {
  it("passes over text that fits and stops on text that doesn't", async () => {
    await show({ text: "Fits." });
    expect(stop()).toBeNull();
    expect(host.textContent).toBe("Fits.");
    await show({ text: "x".repeat(31) });
    expect(stop()).not.toBeNull();
    await show({ text: "x".repeat(30) });
    expect(stop()).toBeNull();
  });

  it("measures what the hero shows, with the episode's name in front", async () => {
    await show({ text: "x".repeat(28), preview: `Pilot · ${"x".repeat(28)}` });
    expect(stop()).not.toBeNull();
  });

  it("stays a stop when the popup says more than the hero", async () => {
    await show({ text: "One. Two.", preview: "Pilot · One." });
    expect(stop()).not.toBeNull();
  });

  it("keeps focus when the text gets shorter under it, until focus leaves", async () => {
    await show({ text: "x".repeat(40) });
    stop()!.focus();
    await show({ text: "Short." });
    expect(document.activeElement).toBe(stop());
    await act(async () => stop()!.blur());
    await frame();
    expect(stop()).toBeNull();
  });

  it("keeps focus when a translation leaves the popup with nothing more to say", async () => {
    await show({ text: "One. Two.", preview: "Pilot · One." });
    stop()!.focus();
    await show({ text: "One.", preview: "Pilot · One." });
    expect(document.activeElement).toBe(stop());
  });

  it("measures again when the text size or weight arrives", async () => {
    await show({ text: "x".repeat(28) });
    expect(stop()).toBeNull();
    vi.spyOn(Element.prototype, "scrollHeight", "get").mockReturnValue(120);
    await act(async () => { document.documentElement.dataset.textWeight = "strong"; await Promise.resolve(); });
    expect(stop()).not.toBeNull();
    delete document.documentElement.dataset.textWeight;
  });
});
