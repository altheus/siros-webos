import { useCallback, useEffect, useMemo, useState } from "react";
import { getHomeRails } from "../api/silo";
import { FeaturedRailsScreen } from "../components/FeaturedRailsScreen";
import { focusFirstContentCard } from "../navigation/spatial";
import { loadHomeLayout } from "../api/homeLayout";
import { arrangeHomeRails, hasLocalHomeLayout, readHomeSectionLayout } from "../core/homeSections";
import { cachedHomeRails, homeRailsKey, storeHomeRails } from "../core/homeRailsCache";
import { noteLaunchStep } from "../core/bootSplash";
import { useWatchStateRefresh } from "../core/watchState";
import type { HomeRail, Session, SiloItem } from "../types";
import { LoadingState } from "../components/LoadingState";

/** Whether the launch timeline has the moment Home's rows arrived from the server. */
let homeDataNoted = false;

export function HomeScreen({
  session,
  onOpen,
  onExplore
}: {
  session: Session;
  onOpen: (item: SiloItem) => void;
  onExplore?: (rail: HomeRail) => void;
}) {
  const key = homeRailsKey(session);
  const [rails, setRails] = useState<HomeRail[]>(() => cachedHomeRails(session) ?? []);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(() => !cachedHomeRails(session));

  useEffect(() => {
    let alive = true;
    const cached = cachedHomeRails(session);
    if (cached) setRails(cached);
    setLoading(!cached);
    getHomeRails(session)
      .then((next) => {
        if (!homeDataNoted) { homeDataNoted = true; noteLaunchStep("home-data"); }
        const merged = storeHomeRails(session, next);
        if (alive) { setRails(merged); setError(""); }
      })
      // A failed refresh keeps the rows already on screen.
      .catch((err) => { if (alive && !cachedHomeRails(session)) setError(err instanceof Error ? err.message : "Failed to load home"); })
      .finally(() => alive && setLoading(false));
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const refreshRails = useCallback(() => getHomeRails(session)
    .then(next => setRails(storeHomeRails(session, next)))
    .catch(() => undefined), [session]);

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
    if (loading) return;
    const frame = requestAnimationFrame(focusFirstContentCard);
    return () => cancelAnimationFrame(frame);
  }, [loading]);

  // The server sends the rows in the profile's order without the hidden ones. Only a layout still
  // kept on this TV has to be applied here.
  const arranged = useMemo(() => arrangeHomeRails(rails, readHomeSectionLayout(session)), [rails, session]);

  if (loading) return <LoadingState label="Loading your Silo" />;

  return (
    <FeaturedRailsScreen
      rails={arranged}
      session={session}
      onOpen={onOpen}
      onExplore={onExplore}
      error={error}
      emptyTitle="Your library will show up here"
      emptyDescription="Connect a library on your Silo server to get started."
      restoreKey={`home|${key}`}
    />
  );
}
