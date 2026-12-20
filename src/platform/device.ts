const STORAGE_KEY = "silo-webos-device-id";

export function getDeviceId(): string {
  const existing = localStorage.getItem(STORAGE_KEY);
  if (existing) return existing;

  const generated =
    globalThis.crypto?.randomUUID?.() ??
    `webos-${Date.now()}-${Math.random().toString(16).slice(2)}`;

  localStorage.setItem(STORAGE_KEY, generated);
  return generated;
}

export const clientIdentity = {
  client: "Hopper for webOS",
  device: "LG webOS TV",
  /** Stamped at build time: the semantic version, MAJOR.MINOR.PATCH (#339). Sent to Silo as app_version. */
  version: __APP_VERSION__,
  /** A development build after that version, not a release (see vite.config.ts). */
  dev: __APP_DEV_BUILD__,
  /** The build number (the commit count), shown and kept in diagnostics, never sent to Silo. Empty without git. */
  build: __APP_BUILD__,
  /** Short commit hash of the build. Empty when built without git. */
  commit: __APP_COMMIT__
};
