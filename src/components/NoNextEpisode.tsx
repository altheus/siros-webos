import { useEffect, useState, type ReactNode } from "react";
import { getNextAiringDay } from "../api/nextAiring";
import { nextEpisodeText } from "../core/nextAiring";
import type { Session, SiloItem } from "../types";

/** How long the line stays empty for the answer before it shows `children`. A later answer still replaces them. */
const WAIT_MS = 3000;

/** The end card's line after a series' last available episode (#455): when the next one airs, or `children` when that isn't known. */
export function NoNextEpisode({ session, item, children }: { session: Session; item: SiloItem; children: ReactNode }) {
  const episode = item.Type === "Episode" && Boolean(item.SeriesId);
  const [text, setText] = useState<string | undefined>(episode ? undefined : "");
  useEffect(() => {
    if (!episode) return;
    let alive = true;
    const timer = window.setTimeout(() => setText(current => current ?? ""), WAIT_MS);
    getNextAiringDay(session, item)
      .then(day => { if (alive) setText(nextEpisodeText(day)); })
      .catch(() => { if (alive) setText(""); });
    return () => { alive = false; window.clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, item.Id]);
  // A no-break space holds the line's height while it waits.
  return text === undefined ? " " : text ? `${text}.` : children;
}
