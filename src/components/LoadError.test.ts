import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { apiError, NetworkError } from "../api/errors";
import { LoadError, retryDelay } from "./LoadError";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let host: HTMLElement;
const onRetry = vi.fn();
beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  onRetry.mockReset();
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.useRealTimers(); vi.restoreAllMocks(); });

const show = (cause: unknown, busy = false) => act(async () => { root.render(createElement(LoadError, { title: "Couldn't load your favorites", cause, busy, onRetry })); });
const wait = (ms: number) => act(async () => { vi.advanceTimersByTime(ms); });
const button = () => host.querySelector("button")!;

describe("a load that failed (#435)", () => {
  it("says why and puts focus on Try Again", async () => {
    await show(apiError("/favorites", 403));
    await wait(50);
    expect(host.textContent).toContain("Couldn't load your favorites");
    expect(host.textContent).toContain("This profile doesn't have access to this.");
    expect(document.activeElement).toBe(button());
    button().click();
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("leaves focus that is on another control", async () => {
    const other = document.body.appendChild(document.createElement("button"));
    other.focus();
    await show(apiError("/favorites", 503));
    await wait(50);
    expect(document.activeElement).toBe(other);
    other.remove();
  });

  it("tries again by itself, waiting longer each time, and keeps focus while it does", async () => {
    await show(apiError("/favorites", 503));
    await wait(1_900);
    expect(onRetry).not.toHaveBeenCalled();
    await wait(200);
    expect(onRetry).toHaveBeenCalledTimes(1);
    await show(apiError("/favorites", 503), true);
    expect(document.activeElement).toBe(button());
    await wait(60_000);
    expect(onRetry).toHaveBeenCalledTimes(1);
    await show(new NetworkError());
    await wait(3_900);
    expect(onRetry).toHaveBeenCalledTimes(1);
    await wait(200);
    expect(onRetry).toHaveBeenCalledTimes(2);
  });

  it("leaves a refusal to the viewer", async () => {
    await show(apiError("/favorites", 404));
    await wait(120_000);
    expect(onRetry).not.toHaveBeenCalled();
  });

  it("waits as long as the server asks", () => {
    const asked = apiError("/auth/refresh", 503, "", { retryAfterSeconds: 45 });
    expect(retryDelay(0, asked)).toBe(45_000);
    expect(retryDelay(0, apiError("/x", 503))).toBe(2_000);
    expect(retryDelay(9, apiError("/x", 503))).toBe(30_000);
  });
});
