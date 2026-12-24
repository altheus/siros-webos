import type { Session } from "../types";

/*
 * Where the account's sign-in may go: the origin of the server signed in to, and nowhere else.
 * A playback plan can name media on another host (a delivery node), and those addresses authorise
 * themselves. Anything that puts the sign-in on an address a server answer gave goes through here.
 *
 * Silo's `/stream/v3` node routes do take the sign-in; a server gives them only to a client that
 * lists `authorized_media_origins_v1`, which Hopper doesn't. Listing it would need this widened.
 */

/** Whether `url`, as the browser would read it, is on the signed-in server's origin. */
export function isOwnServer(session: Pick<Session, "serverUrl">, url: string): boolean {
  const origin = (value: string) => {
    try {
      const parsed = new URL(value, window.location.href);
      return /^https?:$/.test(parsed.protocol) ? parsed.origin : null;
    } catch {
      return null;
    }
  };
  const own = origin(session.serverUrl);
  return own != null && origin(url) === own;
}

/** The sign-in and profile headers. Send them only through `mediaHeaders` for a server-given address. */
export function accountHeaders(session: Session): Record<string, string> {
  return {
    Authorization: `Bearer ${session.accessToken}`,
    ...(session.profileId ? { "X-Profile-Id": session.profileId } : {}),
    ...(session.profileToken ? { "X-Profile-Token": session.profileToken } : {})
  };
}

/**
 * The headers for a request to `url`: the plan's own (`plan.stream.headers`), and the account's
 * when `url` is on the signed-in server. `account` lets a stream keep the ones it started with.
 */
export function mediaHeaders(session: Session, url: string, planHeaders?: Record<string, string>, account = accountHeaders(session)): Record<string, string> {
  return { ...(isOwnServer(session, url) ? account : {}), ...(planHeaders ?? {}) };
}

/**
 * The address a media element opens. It sends no headers, so on the signed-in server the access
 * token goes in the `token` parameter; another host's address is used as it is.
 */
export function mediaElementUrl(session: Session, url: string): string {
  if (!session.accessToken || !isOwnServer(session, url)) return url;
  const parsed = new URL(url, window.location.href);
  parsed.searchParams.set("token", session.accessToken);
  return parsed.toString();
}
