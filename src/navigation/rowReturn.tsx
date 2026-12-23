import { createContext, useContext, useEffect, useRef } from "react";
import type { MutableRefObject, ReactNode } from "react";
import type { RowPlace } from "../types";
import { focusFromPointer } from "./pointer";

/**
 * Back to a card in a row on a title's or a box set's page (#439). Grids have core/returnPlace and
 * Home's rows their own memory; these rows load one by one after the page, so the row itself
 * (MediaRail) takes focus when it appears. The page's route carries the place.
 */
const RowReturnContext = createContext<MutableRefObject<RowPlace | undefined>>({ current: undefined });

export function RowReturn({ place, children }: { place: RowPlace | undefined; children: ReactNode }) {
  const pending = useRef(place);
  // Once the viewer has moved, with the remote or the pointer, a row that loads late leaves focus
  // alone. The Back that closed the player may still be held.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (!event.repeat) pending.current = undefined; };
    const onFocus = () => { if (focusFromPointer()) pending.current = undefined; };
    window.addEventListener("keydown", onKey, true);
    document.addEventListener("focusin", onFocus);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      document.removeEventListener("focusin", onFocus);
    };
  }, []);
  return <RowReturnContext.Provider value={pending}>{children}</RowReturnContext.Provider>;
}

/** The place waiting for its row, until it is used. */
export function useRowReturn() {
  return useContext(RowReturnContext);
}

/** Whether the page was opened to return to a row: it then leaves its own Play button unfocused. Stays as it was when the page opened. */
export function useReturnedToRow() {
  return useRef(useRowReturn().current !== undefined);
}
