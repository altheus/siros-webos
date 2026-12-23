import { useEffect, useRef } from "react";
import { placeIndex, type CardPlace } from "../core/returnPlace";
import { focusFirstContentCard, focusReturnedCard } from "./spatial";

/**
 * Focus for a screen with a grid of cards, once it has loaded: the card the viewer left (or the
 * one that took its position), else the first, as on any visit. `ids` are the grid's cards in
 * order, memoised. `onReturned` runs once, when the place has been used.
 */
export function useGridEntryFocus(loading: boolean, ids: string[], place: CardPlace | undefined, onReturned?: () => void) {
  const pending = useRef(place);
  useEffect(() => {
    if (loading) return;
    const frame = requestAnimationFrame(() => {
      const target = pending.current;
      // An empty grid (a failed load, or nothing left) enters as usual and keeps the place for a retry.
      if (!target || !ids.length) { focusFirstContentCard(); return; }
      pending.current = undefined;
      onReturned?.();
      focusReturnedCard(placeIndex(ids, target));
    });
    return () => cancelAnimationFrame(frame);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, ids]);
}
