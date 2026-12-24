type AppVersion = { version: string; beta?: boolean; build?: string; commit?: string };

/** The short version, as Settings shows it under its menu: "0.1.0 beta". */
export function shortVersion(app: AppVersion): string {
  return app.beta ? `${app.version} beta` : app.version;
}

/**
 * The version as Settings → Support & About and Report a Problem show it: "0.1.0 beta (build 712,
 * abc1234)". The build number and commit are left out when the build had no git; the commit ends in
 * "+" when the build had uncommitted changes.
 */
export function versionLabel(app: AppVersion): string {
  const extra = [app.build ? `build ${app.build}` : "", app.commit ?? ""].filter(Boolean).join(", ");
  return extra ? `${shortVersion(app)} (${extra})` : shortVersion(app);
}
