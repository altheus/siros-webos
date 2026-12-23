import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";
import { connectionStatus, holdBlipReload, subscribeConnection } from "../api/connection";
import { ApiError, errorReason, mayPass } from "../api/errors";
import { focusFirstContentCard } from "../navigation/spatial";
import { TvButton } from "./TvButton";

const FIRST_RETRY_MS = 2_000;
const MAX_RETRY_MS = 30_000;

/** How long to wait before the next try: 2, 4, 8, 16, then 30 s, or longer when the server asks for it. */
export function retryDelay(tries: number, cause: unknown): number {
  const wait = Math.min(MAX_RETRY_MS, FIRST_RETRY_MS * 2 ** tries);
  const asked = cause instanceof ApiError ? (cause.retryAfterSeconds ?? 0) * 1000 : 0;
  return Math.max(wait, Math.min(asked, 5 * 60_000));
}

/**
 * What a screen shows in place of content that couldn't be loaded (#435): what is missing, why in
 * plain words, and a focused Try Again. A failure that can pass by itself (the server is having
 * trouble, or doesn't answer) is also tried again on its own.
 *
 * Keep it on screen while the retry runs, with `busy`, and take it away only once content is there:
 * clear the error in the load's `then`, not before it starts. Otherwise focus is lost on every try.
 */
export function LoadError({ title, cause, onRetry, busy = false, placesFocus = false, note, children }: {
  /** What couldn't be loaded, with no full stop: "Couldn't load your favorites". */
  title: string;
  cause: unknown;
  onRetry: () => void;
  /** The retry is running. */
  busy?: boolean;
  /** The screen puts focus on its content itself when a load ends, perhaps on the card Back returns to. */
  placesFocus?: boolean;
  /** One more line, such as "You're still signed in." */
  note?: string;
  /** More buttons beside Try Again. */
  children?: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLDivElement>(null);
  const tries = useRef(0);
  const retry = useRef(onRetry);
  retry.current = onRetry;

  // Focus goes to Try Again unless the viewer is somewhere else on the screen or in the top menu.
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const active = document.activeElement;
      const free = !active || active === document.body || active.matches(".tv-nav [data-nav-primary][aria-current='page']");
      // The connection-lost dialog takes focus back at once, and hands it here when it closes.
      if (free || active.closest(".connection-lost-scrim")) button.current?.querySelector("button")?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, []);

  // The content is in: focus that was here moves on to it.
  useLayoutEffect(() => {
    if (placesFocus) return;
    const own = box.current;
    return () => {
      if (own?.contains(document.activeElement)) requestAnimationFrame(focusFirstContentCard);
    };
  }, [placesFocus]);

  const passing = mayPass(cause);
  useEffect(() => passing ? holdBlipReload() : undefined, [passing]);

  useEffect(() => {
    if (busy || !mayPass(cause)) return;
    let timer: number | undefined;
    const again = () => {
      // Nobody is looking: wait until the app is back in front.
      if (document.visibilityState === "hidden") { timer = window.setTimeout(again, FIRST_RETRY_MS); return; }
      window.clearTimeout(timer);
      tries.current += 1;
      retry.current();
    };
    timer = window.setTimeout(again, retryDelay(tries.current, cause));
    let was = connectionStatus();
    const unsubscribe = subscribeConnection(() => {
      const now = connectionStatus();
      if (now === "reachable" && was !== now) again();
      was = now;
    });
    return () => { window.clearTimeout(timer); unsubscribe(); };
  }, [cause, busy]);

  return (
    <div className="empty-state load-error" ref={box}>
      <div role="alert">
        <h2>{title}</h2>
        <p>{errorReason(cause) || "Something went wrong."}</p>
        {note ? <p>{note}</p> : null}
      </div>
      <div className="load-error-actions" ref={button}>
        <TvButton type="button" aria-disabled={busy} onClick={() => { if (!busy) onRetry(); }}>{busy ? "Trying again…" : "Try Again"}</TvButton>
        {children}
      </div>
    </div>
  );
}
