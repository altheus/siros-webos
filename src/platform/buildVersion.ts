/**
 * Which version a build carries (vite.config.ts). Used by the build, not the app.
 *
 * Siros has its own numbers, MAJOR.MINOR.PATCH, set in package.json. Hopper's release tags are on this
 * history too and are left alone: its number would say nothing about which Siros this is. What Siros is
 * built from is shown separately (HOPPER_BASE in src/platform/device.ts). Versions below 1.0.0 are betas.
 */
export function resolveBuildVersion(packageVersion: string): { version: string; beta: boolean } {
  if (!/^\d+\.\d+\.\d+$/.test(packageVersion)) throw new Error(`package.json version must be MAJOR.MINOR.PATCH, not ${packageVersion}`);
  return { version: packageVersion, beta: packageVersion.startsWith("0.") };
}
