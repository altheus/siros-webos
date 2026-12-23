import { useCallback, useEffect, useMemo, useState } from "react";
import { getHomeRails } from "../api/silo";
import { FeaturedRailsScreen } from "../components/FeaturedRailsScreen";
import { focusFirstContentCard } from "../navigation/spatial";
import { loadHomeLayout } from "../api/homeLayout";
import { arrangeHomeRails, hasLocalHomeLayout, readHomeSectionLayout } from "../core/homeSections";
import { cachedHomeRails, homeRailsKey, storeHomeRails } from "../core/homeRailsCache";
import { loadHomeRails } from "../core/launchHome";
import { useHomeRemovals, withoutRemovedSince } from "../core/homeDismissal";
import { useWatchStateRefresh } from "../core/watchState";
import type { HomeRail, OpenItem, Session } from "../types";
import { LoadingState } from "../components/LoadingState";

export function HomeScreen({
  session,
  onOpen,
  onExplore
}: {
  session: Session;
  onOpen: OpenItem;
  onExplore?: (rail: HomeRail) => void;
}) {
  const key = homeRailsKey(session);
  const [rails, setRails] = useState<HomeRail[]>(() => cachedHomeRails(session) ?? []);
  const [error, setError] = useState<unknown>(null);
  const [attempt, setAttempt] = useState(0);
  const [loading, setLoading] = useState(() => !cachedHomeRails(session));

  useEffect(() => {
    let alive = true;
    const cached = cachedHomeRails(session);
    if (cached) setRails(cached);
    setLoading(!cached);
    const startedAt = performance.now();
    loadHomeRails(session)
      .then((next) => {
        const merged = storeHomeRails(session, withoutRemovedSince(session, next, startedAt));
        if (alive) { setRails(merged); setError(null); }
      })
      // A failed refresh keeps the rows already on screen.
      .catch((err) => { if (alive && !cachedHomeRails(session)) setError(err); })
      .finally(() => alive && setLoading(false));
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, attempt]);

  const refreshRails = useCallback(() => {
    const startedAt = performance.now();
    return getHomeRails(session)
      .then(next => { setRails(storeHomeRails(session, withoutRemovedSince(session, next, startedAt))); setError(null); })
      .catch(() => undefined);
  }, [session]);
  const { visible, remove } = useHomeRemovals(session, rails, setRails);

  useWatchStateRefresh(refreshRails, 300, 20_000);

  // A layout this TV kept before the server did (#324) is moved there once, after Home is up.
  useEffect(() => {
    if (loading || !hasLocalHomeLayout(session)) return;
    let alive = true;
    loadHomeLayout(session)
      .then(layout => { if (alive && layout && !hasLocalHomeLayout(session)) return refreshRails(); })
      .catch(() => undefined);
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, loading]);

  useEffect(() => {
    if (loading || error) return;
    const frame = requestAnimationFrame(focusFirstContentCard);
    return () => cancelAnimationFrame(frame);
    // Only when a load ends: rows that come in later by themselves leave focus where it is.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading]);

  // The server sends the rows in the profile's order without the hidden ones. Only a layout still
  // kept on this TV has to be applied here.
  const arranged = useMemo(() => arrangeHomeRails(visible, readHomeSectionLayout(session)), [visible, session]);

  if (loading && !error) return <LoadingState label="Loading your Silo" />;

  return (
    <FeaturedRailsScreen
      rails={arranged}
      session={session}
      onOpen={onOpen}
      onExplore={onExplore}
      onRemove={remove}
      error={error}
      errorTitle="Couldn't load Home"
      onRetry={() => setAttempt(value => value + 1)}
      retrying={loading}
      emptyTitle="Your library will show up here"
      emptyDescription="Connect a library on your Silo server to get started."
      restoreKey={`home|${key}`}
    />
  );
}
