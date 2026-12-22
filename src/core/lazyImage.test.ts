import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { releaseWhenRemoved } from "./lazyImage";

function image(complete: boolean) {
  const element = document.createElement("img");
  element.setAttribute("src", "https://silo.example/a.webp");
  Object.defineProperty(element, "complete", { value: complete });
  document.body.append(element);
  return element;
}

describe("releaseWhenRemoved", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); document.body.innerHTML = ""; });

  it("drops the request of an image removed before it loaded", () => {
    const element = image(false);
    const cleanup = releaseWhenRemoved(element);
    element.remove();
    cleanup?.();
    vi.runAllTimers();
    expect(element.hasAttribute("src")).toBe(false);
  });

  it("leaves a loaded image alone", () => {
    const element = image(true);
    const cleanup = releaseWhenRemoved(element);
    element.remove();
    cleanup?.();
    vi.runAllTimers();
    expect(element.hasAttribute("src")).toBe(true);
  });

  it("leaves an image that is still on the page alone", () => {
    const element = image(false);
    releaseWhenRemoved(element)?.();
    vi.runAllTimers();
    expect(element.hasAttribute("src")).toBe(true);
  });
});
