import { afterEach, describe, expect, it } from "vitest";
import { afterBootSplashStarts, contentReady, createLiftCheck } from "./bootSplash";

const HOLD_END = 250;

/** Runs frames 16 ms apart (or `gaps[time]` ms) until the check lifts, and returns when it did. */
function liftAt(ready: (now: number) => boolean, slow: (now: number) => boolean = () => false) {
  const check = createLiftCheck(HOLD_END);
  for (let now = 0; now < 10_000; now += slow(now) ? 100 : 16) {
    if (check.frame(now, ready(now))) return { at: now, content: check.content()! };
  }
  throw new Error("never lifted");
}

describe("createLiftCheck", () => {
  it("lifts on the first frame after the hold when the screen was ready and smooth during it", () => {
    const { at, content } = liftAt(() => true);
    expect(at).toBe(256);
    expect(content).toEqual({ at: 0, timedOut: false });
  });

  it("never lifts before the hold is over", () => {
    expect(liftAt(() => true).at).toBeGreaterThanOrEqual(HOLD_END);
  });

  it("waits for the content, then for four frames on time", () => {
    const { at, content } = liftAt(now => now >= 800);
    expect(content.at).toBe(800);
    expect(at).toBe(800 + 4 * 16);
  });

  it("counts frames again when more content turns up", () => {
    const { at, content } = liftAt(now => now < 256 - 16 || now >= 512);
    expect(content.at).toBe(512);
    expect(at).toBe(512 + 4 * 16);
  });

  it("does not take frames that were smooth before a stall", () => {
    const { at } = liftAt(() => true, now => now >= 208 && now < 500);
    expect(at).toBe(508 + 4 * 16);
  });

  it("stops waiting for content 1.5 s after the hold", () => {
    const { at, content } = liftAt(() => false);
    expect(content.timedOut).toBe(true);
    expect(content.at).toBeGreaterThanOrEqual(HOLD_END + 1500);
    expect(at).toBe(content.at + 4 * 16);
  });

  it("stops waiting for smooth frames 1 s after the content", () => {
    const { at, content } = liftAt(now => now >= 400, () => true);
    expect(at).toBe(content.at + 1000);
  });
});

describe("contentReady", () => {
  afterEach(() => { document.body.innerHTML = ""; });
  const picture = "<img src=\"data:image/gif;base64,R0lGODlhAQABAAAAACw=\">";
  const root = (html: string) => {
    document.body.innerHTML = `<div id="root">${html}</div>`;
    document.querySelectorAll("img").forEach(image => Object.defineProperty(image, "complete", { value: true }));
  };

  it("is false with no pictures yet", () => {
    root("<main></main>");
    expect(contentReady()).toBe(false);
  });

  it("is false while a screen is loading, even with the profile picture loaded", () => {
    root(`${picture}<div class="loading-state"></div>`);
    expect(contentReady()).toBe(false);
  });

  it("is true once the pictures have loaded", () => {
    root(picture);
    expect(contentReady()).toBe(true);
  });
});

describe("afterBootSplashStarts", () => {
  const splashWindow = window as unknown as { __bootSplashStart?: number; __bootSplashLog?: [string, number][] };
  afterEach(() => { document.body.innerHTML = ""; delete splashWindow.__bootSplashStart; delete splashWindow.__bootSplashLog; });

  it("notes the render step when the animation has already started", () => {
    document.body.innerHTML = '<div id="boot-splash"></div>';
    splashWindow.__bootSplashStart = 1;
    splashWindow.__bootSplashLog = [];
    let ran = 0;
    afterBootSplashStarts(() => { ran += 1; });
    expect(ran).toBe(1);
    expect(splashWindow.__bootSplashLog.map(([name]) => name)).toEqual(["render"]);
  });
});
