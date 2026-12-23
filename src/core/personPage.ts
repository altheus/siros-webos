import type { SiloItem } from "../types";
import type { CardPlace } from "./returnPlace";
import { calendarDay, formatAirDate } from "./episodeLabel";

/**
 * A person's page (#457): the facts under the name (Android's personMetadataBadges), and which
 * filmography controls are worth showing.
 */

type Life = { birthDate?: string; deathDate?: string; birthplace?: string };

/** Whole years between two calendar days, or null when the end comes first. */
function yearsBetween(from: Date, to: Date) {
  const beforeBirthday = to.getMonth() < from.getMonth() || (to.getMonth() === from.getMonth() && to.getDate() < from.getDate());
  const years = to.getFullYear() - from.getFullYear() - (beforeBirthday ? 1 : 0);
  return years >= 0 ? years : null;
}

/** "Born Jan 1, 1980", "46 years old" (or "Died Mar 2, 2020 (age 40)"), birthplace. A date that isn't one shows as the server sent it. */
export function personFacts(person: Life, today = new Date()): string[] {
  const written = (raw: string | undefined) => {
    const day = calendarDay(raw);
    return day ? formatAirDate(day) : raw?.trim() ?? "";
  };
  const born = calendarDay(person.birthDate);
  const died = written(person.deathDate);
  const end = died ? calendarDay(person.deathDate) : today;
  const age = born && end ? yearsBetween(born, end) : null;
  const facts = [written(person.birthDate) ? `Born ${written(person.birthDate)}` : ""];
  if (died) facts.push(age != null ? `Died ${died} (age ${age})` : `Died ${died}`);
  else if (age != null) facts.push(age === 1 ? "1 year old" : `${age} years old`);
  facts.push(person.birthplace?.trim() ?? "");
  return facts.filter(Boolean);
}

export type FilmographySort = "newest" | "title";
export type FilmographyType = "movie" | "series";
/** What the grid lists. No `type` is everything. The server filters and sorts it (`/catalog?source=person`). */
export type FilmographyView = { sort: FilmographySort; type?: FilmographyType };

/** `/catalog`'s sort for each choice. */
export const FILMOGRAPHY_SORTS: Record<FilmographySort, string> = { newest: "-release_date", title: "title" };

/** How many titles the person has, and how many of them are movies and series. */
export type FilmographyCounts = { all: number; movie: number; series: number };

/** Where Back returns to: the title, in the grid as it was sorted and split. */
export type FilmographyPlace = CardPlace & { view: FilmographyView; counts?: FilmographyCounts };

/** The counts when the unfiltered list came whole, so nothing more has to be asked. */
export function countFilmography(items: Pick<SiloItem, "Type">[]): FilmographyCounts {
  return { all: items.length, movie: items.filter(item => item.Type === "Movie").length, series: items.filter(item => item.Type === "Series").length };
}

/** Titles that fit in one row need no sorting or splitting. */
const ONE_ROW = 6;

/** The controls to show: none for a filmography of one row, and no split when every title is of one type. */
export function filmographyControls(counts: FilmographyCounts | undefined): { sort: boolean; types: FilmographyType[] } {
  if (!counts || counts.all <= ONE_ROW) return { sort: false, types: [] };
  const types = (["movie", "series"] as const).filter(type => counts[type] > 0 && counts[type] < counts.all);
  return { sort: true, types };
}
