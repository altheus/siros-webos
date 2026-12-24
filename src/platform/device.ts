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

/** The Hopper this Siros is built from, shown in Settings, where about 35 characters fit. Change it with every merge from Hopper. */
export const HOPPER_BASE = "Hopper 1.4.0+ (24 December 2026)";

export const clientIdentity = {
  client: "Siros for webOS",
  device: "LG webOS TV",
  /** Stamped at build time: Siros's own version from package.json, MAJOR.MINOR.PATCH. Sent to Silo as app_version. */
  version: __APP_VERSION__,
  /** A version below 1.0.0 (see src/platform/buildVersion.ts). */
  beta: __APP_BETA__,
  /** The build number (the commit count), shown and kept in diagnostics, never sent to Silo. Empty without git. */
  build: __APP_BUILD__,
  /** Short commit hash of the build. Empty when built without git. */
  commit: __APP_COMMIT__
};
