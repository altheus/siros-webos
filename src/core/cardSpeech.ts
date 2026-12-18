/**
 * What a card says to the TV's screen reader, LG Audio Guidance (#257). The card's label replaces
 * everything inside it, so it carries what the card shows: the title, its caption, and whether it
 * was watched or how far. An episode code is spoken as words ("S01E02" would be read letter by
 * letter), and the " · " between caption parts becomes a pause.
 */

const EPISODE_CODE = /\bS(\d+)\s*[·:]?\s*E(\d+)(?:\s*[–-]\s*E?(\d+))?\b/g;

export function spokenCaption(caption: string) {
  return caption
    .replace(EPISODE_CODE, (_code, season: string, episode: string, end?: string) =>
      `Season ${Number(season)}, Episode${end ? "s" : ""} ${Number(episode)}${end ? ` to ${Number(end)}` : ""}`)
    .split(/\s+·\s+/)
    .map(part => part.trim())
    .filter(Boolean)
    .join(", ");
}

export function cardSpeech(name: string, caption: string | number | undefined, watched: boolean, progressPercent: number) {
  const state = watched ? "Watched" : progressPercent > 0 && progressPercent < 100 ? `${Math.round(progressPercent)}% watched` : "";
  return [name, spokenCaption(String(caption ?? "")), state].filter(Boolean).join(", ");
}
