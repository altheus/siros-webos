import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getHistoryPage, imageUrl } from "../api/silo";
import { errorText } from "../api/errors";
import { MediaCard } from "../components/MediaCard";
import { forgetPlace, loadToPlace, rememberedPlace, rememberPlace, type CardPlace } from "../core/returnPlace";
import { useGridEntryFocus } from "../navigation/entryFocus";
import { focusAddedCards } from "../navigation/spatial";
import type { OpenItem, Session, SiloItem } from "../types";
import { LoadingState } from "../components/LoadingState";
import { LoadError } from "../components/LoadError";

export function HistoryScreen({ session, onOpen }: {
  session: Session;
  onOpen: OpenItem;
}) {
  const [returned] = useState(() => rememberedPlace<CardPlace>(session, "history"));
  const [items, setItems] = useState<SiloItem[]>([]);
  const [cursor, setCursor] = useState<string | undefined>();
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [loadMoreError, setLoadMoreError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const sentinel = useRef<HTMLDivElement>(null);
  const seenCursors = useRef(new Set<string>());

  useEffect(() => {
    let alive = true;
    setLoading(true);
    // Back loads as far as the card that was opened.
    loadToPlace(next => getHistoryPage(session, next), rememberedPlace<CardPlace>(session, "history"), () => alive)
      .then(page => {
        if (!alive) return;
        setItems(page.items);
        setCursor(page.nextCursor);
        setError(null);
      })
      .catch(cause => { if (alive) setError(cause); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [session, attempt]);

  const loadMore = useCallback(async () => {
    if (!cursor || loadingMore) return;
    setLoadingMore(true);
    setLoadMoreError("");
    try {
      if (seenCursors.current.has(cursor)) {
        setCursor(undefined);
        throw new Error("Silo repeated a watch history cursor.");
      }
      const page = await getHistoryPage(session, cursor);
      // Only once it has answered: a page that failed is asked for again with the same cursor.
      seenCursors.current.add(cursor);
      if (page.nextCursor && seenCursors.current.has(page.nextCursor)) {
        setCursor(undefined);
        throw new Error("Silo returned an invalid watch history continuation.");
      }
      focusAddedCards(sentinel.current);
      setItems(current => {
        const ids = new Set(current.map(item => item.Id));
        return [...current, ...page.items.filter(item => {
          if (ids.has(item.Id)) return false;
          ids.add(item.Id);
          return true;
        })];
      });
      setCursor(page.nextCursor);
    } catch (cause) {
      setLoadMoreError(errorText(cause, "Couldn't load more watch history."));
    } finally {
      setLoadingMore(false);
    }
  }, [cursor, loadingMore, session]);

  const cardIds = useMemo(() => items.map(item => item.Id), [items]);
  useGridEntryFocus(loading || Boolean(error), cardIds, returned, () => forgetPlace("history"));

  useEffect(() => {
    if (!cursor || loading || loadMoreError) return;
    const target = sentinel.current;
    if (!target || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) void loadMore();
    }, { rootMargin: "1000px 0px" });
    observer.observe(target);
    return () => observer.disconnect();
  }, [cursor, loading, loadMoreError, loadMore]);

  return (
    <main className="content-screen history-screen">
      {error ? (
        <LoadError title="Couldn't load your watch history" cause={error} busy={loading} placesFocus onRetry={() => setAttempt(value => value + 1)} />
      ) : loading ? <LoadingState label="Loading watch history" /> : items.length ? (
        <div className="library-grid">
          {items.map((item, index) => <MediaCard key={item.Id} session={session} item={item} image={imageUrl(session, item)} onOpen={options => { rememberPlace<CardPlace>(session, "history", { id: item.Id, index }); onOpen(item, options); }} />)}
        </div>
      ) : <div className="empty-state"><h2>No watch history yet</h2><p>Titles you watch will appear here.</p></div>}
      {loadMoreError ? <div className="error" role="alert">{loadMoreError}</div> : null}
      {cursor ? <div className="history-load-more" ref={sentinel} aria-live="polite">
        <button data-tv-focusable="true" className="tv-button secondary" aria-disabled={loadingMore} onClick={() => void loadMore()}>{loadingMore ? "Loading more history…" : "Load more"}</button>
      </div> : null}
    </main>
  );
}
