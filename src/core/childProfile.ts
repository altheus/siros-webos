/**
 * What a child's profile shows (#450): the same app with less in it. No Calendar, Requests or
 * Watch Party, the certificate and the length as a title's only facts, larger covers unless the
 * profile has a size of its own, and a short hold menu. It limits nothing: what the profile may
 * see, and whether it may make requests, is the server's. Unlike the PIN (core/childLock), a
 * profile not yet known to be a child's is shown as anyone's.
 */
import type { Session, SiloItem } from "../types";
import { runtimeText, type HeroFacts } from "./heroMetadata";
import type { OverlayData } from "./cardOverlays";

export function childsApp(session: Session | null | undefined): boolean {
  return session?.profileIsChild === true;
}

/** Main screens left out of a child's app, however they are reached (a saved route too). */
export function hiddenFromChild(section: string): boolean {
  return section === "calendar" || section === "requests";
}

/** The facts row beside the certificate: how long it is. For a series, its seasons; for an episode in one, its runtime. */
export function childFacts(item: Pick<SiloItem, "Type" | "RuntimeMinutes" | "SeasonCount">, seasonCount?: number): HeroFacts {
  const seasons = seasonCount ?? item.SeasonCount;
  const length = item.Type === "Series" ? (seasons && seasons > 0 ? `${seasons} ${seasons === 1 ? "Season" : "Seasons"}` : "") : runtimeText(item.RuntimeMinutes);
  return { facts: length ? [length] : [], ratings: [], sources: [] };
}

/** Poster badges without the external scores. */
export function withoutScores(data: OverlayData): OverlayData {
  return { ...data, ratingImdb: undefined, ratingTmdb: undefined, ratingRtCritic: undefined, ratingRtAudience: undefined };
}

const POSTER_SIZES = ["compact", "standard", "large"];

/**
 * The poster size from the effective `ui.card_presentation`. A child's profile that never picked
 * one gets Large; `source` names the scope a value came from, and only the profile's own are a pick.
 */
export function posterSizeFor(value: unknown, source: string | undefined, child: boolean): string {
  let card = value;
  if (typeof card === "string") { try { card = JSON.parse(card); } catch { card = null; } }
  const size = card && typeof card === "object" ? (card as { poster_size?: unknown }).poster_size : undefined;
  if (child && !/^(profile|device)/.test(source ?? "")) return "large";
  return typeof size === "string" && POSTER_SIZES.includes(size) ? size : "standard";
}
