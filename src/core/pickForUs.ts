import type { SiloItem } from "../types";

/**
 * Pick Something for Us (#448): two questions, then one title at a time from the server's Watch
 * Tonight suggestions. This is the logic: which titles fit the answers, in what order they come,
 * and never the same one twice in a visit. The screen is `screens/PickForUsScreen.tsx`.
 */

export type PickLength = "any" | "short" | "medium";

/** A limit is for movies: a series has no one length, so it comes only with "Any length". */
export const PICK_LENGTHS: { id: PickLength; label: string; under?: number }[] = [
  { id: "any", label: "Any length" },
  { id: "short", label: "Under 1h 45m", under: 105 },
  { id: "medium", label: "Under 2h 15m", under: 135 }
];

/** The genres the server takes as a filter (`knownGenres`); any other name is refused. */
export const PICK_GENRES: ReadonlySet<string> = new Set([
  "Action", "Adventure", "Animation", "Comedy", "Crime", "Documentary", "Drama", "Family", "Fantasy",
  "History", "Horror", "Music", "Mystery", "Romance", "Science Fiction", "Thriller", "War", "Western"
]);

/** Few enough to take in at a glance, with "Anything" before them. */
const MOOD_LIMIT = 8;

/**
 * The server takes 200 excluded titles. Every one goes in the address, and 200 long IDs come close
 * to the 8 KB many proxies allow a request line.
 */
export const MAX_EXCLUDED = 160;

/** Artwork addresses from the server are short-lived, so titles held this long unseen are read again. */
export const STALE_MS = 20 * 60_000;

export type PickAnswers = { length: PickLength; mood?: string };
export type PickedTitle = {
  item: SiloItem;
  /** Chosen for this profile, rather than from a general list. */
  personal: boolean;
  /** When the server sent it. */
  readAt: number;
};
/** A title that has been on screen, with the answers it was suggested for. */
export type ShownTitle = PickedTitle & { answers: PickAnswers };
export type PickPage = { items: SiloItem[]; more: boolean; personal: boolean };
export type PickReader = (query: { genre?: string; exclude: string[] }) => Promise<PickPage>;
export type PickStep = "length" | "mood" | "title";
export type PickButton = "play" | "next" | "more" | "previous";

type Card = PickedTitle & {
  /** The genre filters the server returned it for. */
  asked: Set<string>;
};

export function fitsLength(item: SiloItem, length: PickLength) {
  const under = PICK_LENGTHS.find(entry => entry.id === length)?.under;
  if (under == null) return true;
  return item.Type === "Movie" && item.RuntimeMinutes != null && item.RuntimeMinutes > 0 && item.RuntimeMinutes < under;
}

export class PickVisit {
  step: PickStep = "length";
  answers: PickAnswers = { length: "any" };
  /** The moods offered, as they were when the question was asked. */
  moods: string[] = [];
  /** The button used last on a title, which Back from its page or the player returns to. */
  button: PickButton = "play";

  /** This visit's titles in the order they were shown, and which is on screen; past the end when none is. */
  private shown: ShownTitle[] = [];
  private at = 0;
  private cards = new Map<string, Card>();
  private seen = new Set<string>();
  /** The genre filters ("" for none) the server has no more titles for. */
  private finished = new Set<string>();
  private reads = new Map<string, Promise<void>>();
  private readAt: number;

  constructor(readonly owner: string, private read: PickReader, private now: () => number = Date.now) {
    this.readAt = now();
  }

  /** The titles in hand that fit and haven't been shown, best first. */
  private waiting(answers: PickAnswers) {
    return [...this.cards.values()].filter(card => !this.seen.has(card.item.Id)
      && (card.item.Type === "Movie" || card.item.Type === "Series")
      && fitsLength(card.item, answers.length)
      && (!answers.mood || this.inGenre(card, answers.mood)));
  }

  private inGenre(card: Card, genre: string) {
    return card.asked.has(genre) || (card.item.Genres ?? []).includes(genre);
  }

  /** Reads the first page, for the moods, unless titles are already in hand. */
  async start(): Promise<void> {
    await this.fill(1, { length: "any" });
  }

  /** Whether anything that fits has been shown, so running out can be told from finding nothing. */
  shownAny(answers: PickAnswers = this.answers) {
    return [...this.cards.values()].some(card => this.seen.has(card.item.Id) && fitsLength(card.item, answers.length) && (!answers.mood || this.inGenre(card, answers.mood)));
  }

  /** The genres of the titles in hand that fit a length, the most common first, so each one leads to a title. */
  moodsFor(length: PickLength): string[] {
    const counts = new Map<string, number>();
    for (const { item } of this.waiting({ length })) {
      for (const genre of new Set(item.Genres ?? [])) if (PICK_GENRES.has(genre)) counts.set(genre, (counts.get(genre) ?? 0) + 1);
    }
    return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, MOOD_LIMIT).map(([genre]) => genre);
  }

  /** The title `take` would show, so its artwork can load ahead. */
  peek(): PickedTitle | undefined {
    const card = this.waiting(this.answers)[0];
    return card && { item: card.item, personal: card.personal, readAt: card.readAt };
  }

  /** The title on screen. */
  get current(): ShownTitle | undefined {
    return this.shown[this.at];
  }

  /** The one shown before it, which Previous returns to. */
  get before(): ShownTitle | undefined {
    return this.shown[this.at - 1];
  }

  /** What `take` would show: after going back, the titles already shown again, then a new one. */
  get after(): PickedTitle | undefined {
    return this.shown[this.at + 1] ?? this.peek();
  }

  /** Shows `after`, if there is one in hand. */
  take(): ShownTitle | undefined {
    if (this.shown[this.at + 1]) {
      this.at += 1;
      return this.current;
    }
    const next = this.peek();
    if (!next) return undefined;
    this.seen.add(next.item.Id);
    this.shown.push({ ...next, answers: this.answers });
    this.at = this.shown.length - 1;
    return this.current;
  }

  /** Back to the title shown before. False at the first. */
  previous(): boolean {
    if (!this.before) return false;
    this.at -= 1;
    return true;
  }

  /** Takes the title off the screen: the next one is new, and Previous leads to the last one shown. */
  putAway() {
    this.at = this.shown.length;
  }

  /** Whether the title on screen was read long enough ago for its artwork address to have run out. */
  get currentIsStale() {
    return this.current != null && this.now() - this.current.readAt >= STALE_MS;
  }

  /** Reads until `count` titles that fit are waiting, or the server has no more. */
  async fill(count: number, answers: PickAnswers = this.answers): Promise<void> {
    const key = answers.mood ?? "";
    while (this.waiting(answers).length < count && !this.finished.has(key)) await this.readPage(key);
  }

  private readPage(key: string): Promise<void> {
    const running = this.reads.get(key);
    if (running) return running;
    const read = this.readNext(key).finally(() => { this.reads.delete(key); });
    this.reads.set(key, read);
    return read;
  }

  private async readNext(key: string) {
    // With a genre filter only that genre's titles can come back, so only they need excluding.
    const exclude = [...this.cards.values()].filter(card => !key || this.inGenre(card, key)).map(card => card.item.Id);
    if (exclude.length >= MAX_EXCLUDED) { this.finished.add(key); return; }
    const page = await this.read({ genre: key || undefined, exclude });
    const sent = new Set(exclude);
    for (const item of page.items) {
      const known = this.cards.get(item.Id);
      if (known) { if (key) known.asked.add(key); continue; }
      this.cards.set(item.Id, { item, personal: page.personal, readAt: this.now(), asked: new Set(key ? [key] : []) });
    }
    // A page with nothing new would come back the same for ever.
    if (!page.more || !page.items.some(item => !sent.has(item.Id))) this.finished.add(key);
  }

  /** After a while away or idle: titles not shown yet are read again, for artwork that still loads. True when it was time to. */
  refreshIfStale(): boolean {
    if (this.now() - this.readAt < STALE_MS) return false;
    this.readAt = this.now();
    for (const id of [...this.cards.keys()]) if (!this.seen.has(id)) this.cards.delete(id);
    this.finished.clear();
    return true;
  }

  /** A shown title, read again: its artwork address may have run out. */
  updateShown(fresh: SiloItem) {
    const at = this.shown.findIndex(entry => entry.item.Id === fresh.Id);
    if (at < 0) return;
    const { BackdropUrl, PosterUrl, LogoUrl } = fresh;
    const shown = this.shown[at].item;
    this.shown[at] = { ...this.shown[at], readAt: this.now(), item: { ...shown, BackdropUrl: BackdropUrl ?? shown.BackdropUrl, PosterUrl: PosterUrl ?? shown.PosterUrl, LogoUrl: LogoUrl ?? shown.LogoUrl } };
  }
}

let visit: PickVisit | null = null;

/** The visit under way, which a title's page or the player opened from it returns to; else a new one. */
export function pickVisit(owner: string, read: PickReader): PickVisit {
  if (visit?.owner !== owner) visit = new PickVisit(owner, read);
  return visit;
}

/** Left, or opened from the menu: the next visit starts with nothing seen and nothing answered. */
export function endPickVisit() {
  visit = null;
}
