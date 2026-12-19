/**
 * The version as Settings → Accounts, Report a Problem and exported logs show it (#339):
 * "1.3.0 (build 712, abc1234)". The build number and commit are left out when the build had no git.
 */
export function versionLabel(app: { version: string; build?: string; commit?: string }): string {
  const extra = [app.build ? `build ${app.build}` : "", app.commit ?? ""].filter(Boolean).join(", ");
  return extra ? `${app.version} (${extra})` : app.version;
}
