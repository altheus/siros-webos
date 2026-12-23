import { getHomeRails } from "../api/silo";
import type { HomeRail, Session } from "../types";
import { noteLaunchStep } from "./bootSplash";
import { homeRailsKey } from "./homeRailsCache";

/**
 * Home's first load on a launch (#424). The app's first render waits for the startup animation to
 * start, and Home used to ask for its rows only once it had rendered. `main.tsx` asks as soon as the
 * saved sign-in is ready instead, and Home takes the answer when it mounts. These are the requests
 * Home would send itself, only sooner: a launch always opens Home first, whatever screen is
 * restored after it.
 */
let launch: { key: string; startedAt: number; rails: Promise<HomeRail[]> } | undefined;

/** Home mounts well within this. Later (a profile chosen first, say) the rows could be stale. */
const LAUNCH_LOAD_MS = 10_000;

export function startLaunchHome(session: Session) {
  if (!session.profileId) return;
  const rails = getHomeRails(session);
  launch = { key: homeRailsKey(session), startedAt: performance.now(), rails };
  rails.then(() => noteLaunchStep("home-data"), () => undefined);
}

/** Home's rows for a screen that has none yet: the launch's load, once, else a new one. */
export function loadHomeRails(session: Session): Promise<HomeRail[]> {
  const started = launch;
  launch = undefined;
  if (!started || started.key !== homeRailsKey(session) || performance.now() - started.startedAt > LAUNCH_LOAD_MS) return getHomeRails(session);
  // It may have failed before the app was there to notice a lost connection: ask again.
  return started.rails.catch(() => getHomeRails(session));
}
