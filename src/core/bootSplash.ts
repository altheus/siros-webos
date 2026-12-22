/**
 * Controller for the startup splash in index.html (#boot-splash).
 *
 * The splash and its animation are plain HTML and CSS so they are on screen from the first
 * paint. This module only decides when to lift it: once the animation has played in full,
 * counted from the frame it actually started on (index.html sets `__bootSplashStart` and
 * fires "boot-splash-start"), not from when the app mounted. The app loads and lays out
 * underneath meanwhile but isn't drawn until the animation has finished (#218: drawing it
 * stalled the GPU thread the animation needs); then it is drawn behind the finished mark, and
 * the splash lifts once its artwork has loaded and frames are flowing again, so the fade is
 * smooth too. Remote keys are swallowed while it is up. It plays on launches with a saved
 * session only.
 */

/** Fired on window when the splash has left the page. */
const GONE_EVENT = "boot-splash-gone";

/** True from launch until the splash has left the page. */
export const bootSplashUp = () => document.getElementById("boot-splash") !== null;

/** Runs `callback` when the splash has left the page. Returns a function that cancels it. */
export function onBootSplashGone(callback: () => void): () => void {
  window.addEventListener(GONE_EVENT, callback, { once: true });
  return () => window.removeEventListener(GONE_EVENT, callback);
}

/** Length of the animation plus a short hold on the finished mark (timeline in index.html). */
const ANIMATION_MS = 2210;
/** When the last part stops moving: the app is drawn from here, behind the still mark. */
const MOTION_MS = 1960;
const FADE_MS = 400;
/** If the page has not been reported visible this long after the app starts, start the animation anyway. */
const START_FALLBACK_MS = 4000;
/** Safety net: never hold the app behind the splash longer than this after the app starts. */
const MAX_WAIT_MS = 12000;

/** After the animation, wait up to this long for the artwork on screen to load before lifting. */
const CONTENT_WAIT_MS = 1500;
/** Then wait up to this long for frames to flow again, so the fade doesn't stutter. */
const SETTLE_WAIT_MS = 1000;
/** Frames count as flowing after this many in a row, each within this many ms of the last. */
const SMOOTH_FRAMES = 4;
const SMOOTH_FRAME_MS = 40;

/** How many images inside the viewport have not loaded yet; undefined when the app has rendered none. */
export function picturesPending(): number | undefined {
  const images = document.querySelectorAll<HTMLImageElement>("#root img");
  if (!images.length) return undefined;
  let pending = 0;
  for (let index = 0; index < images.length; index += 1) {
    const image = images[index];
    if (image.complete) continue;
    const box = image.getBoundingClientRect();
    if (box.width > 0 && box.bottom > 0 && box.top < window.innerHeight && box.right > 0 && box.left < window.innerWidth) pending += 1;
  }
  return pending;
}

/** True when the app has rendered images and every one inside the viewport has loaded. */
const contentReady = () => picturesPending() === 0;

type SplashWindow = Window & { __bootSplashStart?: number; __bootSplashPlay?: () => void; __bootSplashLog?: Array<[string, number]>; __bootSplashFrames?: Array<[number, number, number | null]> };

/**
 * Records every frame from the reveal to the lift in `window.__bootSplashFrames`: when it came (ms
 * since navigation), how long after the last one, and how many pictures on screen were still
 * loading (null: no pictures yet). It tells a wait for pictures from a wait for drawing.
 */
function recordFrames(lifted: () => boolean) {
  const frames: Array<[number, number, number | null]> = (window as SplashWindow).__bootSplashFrames = [];
  let last = performance.now();
  const tick = (now: number) => {
    if (lifted() || frames.length >= 300) return;
    frames.push([Math.round(now), Math.round(now - last), picturesPending() ?? null]);
    last = now;
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

/**
 * Adds a step to the launch timeline (ms since navigation), which scripts/speed-budget.mjs reads.
 * The steps are listed in docs/PERFORMANCE.md, "The launch timeline".
 */
export function noteLaunchStep(name: string) {
  (window as SplashWindow).__bootSplashLog?.push([name, Math.round(performance.now())]);
}

/**
 * @param play false on a launch with no saved session: the splash is dropped at once and the
 *   sign-in or pairing screen shows, as before.
 */
export function releaseBootSplashWhenDone(play: boolean) {
  const splash = document.getElementById("boot-splash");
  if (!splash) return;
  if (!play) {
    splash.remove();
    return;
  }

  const swallow = (event: KeyboardEvent) => {
    event.preventDefault();
    event.stopImmediatePropagation();
  };
  window.addEventListener("keydown", swallow, true);
  window.addEventListener("keyup", swallow, true);

  noteLaunchStep("app-start");
  let done = false;
  let playedTimer: number | undefined;
  const finish = () => {
    if (done) return;
    done = true;
    window.clearTimeout(playedTimer);
    window.clearTimeout(startFallback);
    window.clearTimeout(cap);
    window.removeEventListener("boot-splash-start", onStart);
    // For checking a launch on a TV (the inspector console, or Settings > Support & About with
    // debug logging on): the launch timeline in ms since navigation.
    noteLaunchStep("lift");
    const timeline = [...((window as SplashWindow).__bootSplashLog ?? [])].sort((a, b) => a[1] - b[1]);
    console.info("[Hopper] startup splash", timeline.map(([name, at]) => `${name}@${at}`).join(" "));
    splash.classList.add("reveal", "leaving");
    window.setTimeout(() => {
      // Keys reach the app from here on (scripts/speed-budget.mjs reads this).
      noteLaunchStep("splash-gone");
      splash.remove();
      window.removeEventListener("keydown", swallow, true);
      window.removeEventListener("keyup", swallow, true);
      window.dispatchEvent(new Event(GONE_EVENT));
    }, FADE_MS);
  };
  // Lift once frames are flowing: drawing the app for the first time keeps the GPU busy for a
  // moment, and the fade would stutter through it.
  const finishWhenSmooth = () => {
    const deadline = performance.now() + SETTLE_WAIT_MS;
    let last = performance.now();
    let smooth = 0;
    const tick = (now: number) => {
      if (done) return;
      smooth = now - last <= SMOOTH_FRAME_MS ? smooth + 1 : 0;
      last = now;
      if (smooth >= SMOOTH_FRAMES || performance.now() >= deadline) finish();
      else requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  };
  // The animation is over: draw the app behind the finished mark. Hold the splash a little
  // longer if the screen is still loading its artwork, so lifting it reveals a finished screen.
  const waitForContent = () => {
    noteLaunchStep("hold-end");
    splash.classList.add("reveal");
    const deadline = performance.now() + CONTENT_WAIT_MS;
    const check = () => {
      if (done) return;
      const ready = contentReady();
      if (ready || performance.now() >= deadline) {
        noteLaunchStep(ready ? "content-ready" : "content-timeout");
        finishWhenSmooth();
      } else playedTimer = window.setTimeout(check, 100);
    };
    check();
  };
  let revealTimer: number | undefined;
  const onStart = () => {
    const startedAt = (window as SplashWindow).__bootSplashStart;
    if (startedAt == null || done) return;
    window.clearTimeout(playedTimer);
    window.clearTimeout(revealTimer);
    revealTimer = window.setTimeout(() => { noteLaunchStep("reveal"); splash.classList.add("reveal"); recordFrames(() => done); }, Math.max(0, startedAt + MOTION_MS - performance.now()));
    playedTimer = window.setTimeout(waitForContent, Math.max(0, startedAt + ANIMATION_MS - performance.now()));
  };
  const startFallback = window.setTimeout(() => (window as SplashWindow).__bootSplashPlay?.(), START_FALLBACK_MS);
  const cap = window.setTimeout(finish, MAX_WAIT_MS);
  window.addEventListener("boot-splash-start", onStart);
  onStart();
}

/** How long the app waits for the splash animation to start before rendering anyway. */
const RENDER_WAIT_MS = 1500;

/**
 * Runs `callback` once the splash animation has started (or at once when there is no splash).
 * The first render of the app blocks the main thread for a second or more on a TV. Starting
 * the animation needs one free main-thread frame, so the app's first render waits for it;
 * after that the compositor keeps the animation moving on its own.
 */
export function afterBootSplashStarts(callback: () => void) {
  const splash = document.getElementById("boot-splash");
  if (!splash || (window as SplashWindow).__bootSplashStart != null) {
    callback();
    return;
  }
  let called = false;
  const run = () => {
    if (called) return;
    called = true;
    window.clearTimeout(timer);
    window.removeEventListener("boot-splash-start", run);
    noteLaunchStep("render");
    callback();
  };
  const timer = window.setTimeout(run, RENDER_WAIT_MS);
  window.addEventListener("boot-splash-start", run);
}
