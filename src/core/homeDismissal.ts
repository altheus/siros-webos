import { useCallback, useEffect, useMemo, useState } from "react";
import type { Dispatch, SetStateAction } from "react";
import { dismissHomeItem } from "../api/silo";
import type { HomeRail, Session, SiloItem } from "../types";
import { showAppNotice } from "./appNotice";
import { homeRailsKey, updateHomeRails } from "./homeRailsCache";
import { publishRailsChanged } from "./watchState";

/**
 * Remove from Continue Watching (#440), by Android's HomeDismissal rules. The server keys two
 * lists differently: a card with progress is dismissed on `continue_watching` against its exact
 * `progress_updated_at`, so playing it again brings it back; a Next Up episode has no progress and
 * is dismissed on `next_up` by its series. Progress wins when a card has both.
 */
export type HomeDismissal = { surface: "continue_watching" | "next_up"; anchor: string };

/** Null when neither list can hold the card, which then has no remove action. */
export function homeDismissal(item: SiloItem): HomeDismissal | null {
  if (item.ProgressUpdatedAt?.trim()) return { surface: "continue_watching", anchor: item.ProgressUpdatedAt };
  if (item.SeriesId?.trim()) return { surface: "next_up", anchor: item.SeriesId };
  return null;
}

/** The show the server drops with this card, from either list. Films and books go one at a time. */
export function droppedSeriesId(item: SiloItem): string | null {
  if (item.Type === "Series") return item.Id;
  return item.Type === "Episode" && item.SeriesId?.trim() ? item.SeriesId : null;
}

/** Rows made from what the profile has played: the only ones a card can be removed from. */
export function isProgressRow(rail: HomeRail): boolean {
  return ["continue_watching", "in_progress", "next_up", "up_next"].includes(rail.sectionType?.toLowerCase() ?? "");
}

/** The rows once `removed` have left the progress rows. A row left empty goes too. */
export function withoutRemoved(rails: HomeRail[], removed: SiloItem[]): HomeRail[] {
  if (!removed.length) return rails;
  const gone = (item: SiloItem) => removed.some(target => {
    // Played again since it was dismissed: the server lists it again, so it stays.
    if (item.Id === target.Id && Date.parse(item.ProgressUpdatedAt ?? "") > Date.parse(target.ProgressUpdatedAt ?? "")) return false;
    const show = droppedSeriesId(target);
    return item.Id === target.Id || (show !== null && (item.Id === show || item.SeriesId === show));
  });
  let changed = false;
  const next = rails.map(rail => {
    if (!isProgressRow(rail)) return rail;
    const items = rail.items.filter(item => !gone(item));
    if (items.length === rail.items.length) return rail;
    changed = true;
    return { ...rail, items };
  }).filter(rail => rail.items.length > 0);
  return changed ? next : rails;
}

/** `confirmedAt`: when the server took it; until then the card is only hidden, and a refusal shows it again. */
type Removal = { owner: string; item: SiloItem; confirmedAt?: number };
let removals: Removal[] = [];
const listeners = new Set<(confirmed?: Removal) => void>();
const publish = (confirmed?: Removal) => { for (const listener of [...listeners]) listener(confirmed); };

/** Rows from a read that began at `startedAt`, without what the server has removed since. */
export function withoutRemovedSince(session: Session, rails: HomeRail[], startedAt: number): HomeRail[] {
  const owner = homeRailsKey(session);
  return withoutRemoved(rails, removals.filter(removal => removal.owner === owner && removal.confirmedAt != null && removal.confirmedAt >= startedAt).map(removal => removal.item));
}

/** Takes the card off its row at once, tells the server, and puts it back if the server refuses. `row`: the row's name. */
export async function removeFromHome(session: Session, item: SiloItem, row: string): Promise<void> {
  const dismissal = homeDismissal(item);
  const owner = homeRailsKey(session);
  if (!dismissal || removals.some(removal => removal.owner === owner && removal.item.Id === item.Id && removal.confirmedAt == null)) return;
  const removal: Removal = { owner, item };
  removals = [...removals.filter(other => other.owner !== owner || other.item.Id !== item.Id), removal];
  publish();
  try {
    await dismissHomeItem(session, dismissal.surface, item.Id, dismissal.anchor);
  } catch (cause) {
    console.warn("[Hopper] could not remove a card from Home", cause);
    removals = removals.filter(other => other !== removal);
    publish();
    showAppNotice(`Couldn't remove ${droppedSeriesId(item) ? item.SeriesName ?? item.Name : item.Name} from ${row}. Try again.`);
    return;
  }
  removal.confirmedAt = performance.now();
  updateHomeRails(session, rails => withoutRemoved(rails, [item]));
  publish(removal);
  // Then read the rows again, as Android TV does: another title may take the free place.
  publishRailsChanged();
}

/** `rails` as a screen shows them, with cards hidden the moment they are removed, and the action. */
export function useHomeRemovals(session: Session, rails: HomeRail[], setRails: Dispatch<SetStateAction<HomeRail[]>>) {
  const owner = homeRailsKey(session);
  const [version, setVersion] = useState(0);
  useEffect(() => {
    const listener = (confirmed?: Removal) => {
      if (confirmed?.owner === owner) setRails(current => withoutRemoved(current, [confirmed.item]));
      setVersion(value => value + 1);
    };
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  }, [owner, setRails]);
  const visible = useMemo(
    () => withoutRemoved(rails, removals.filter(removal => removal.owner === owner && removal.confirmedAt == null).map(removal => removal.item)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rails, owner, version]
  );
  const remove = useCallback((item: SiloItem, row: string) => { void removeFromHome(session, item, row); }, [session]);
  return { visible, remove };
}
