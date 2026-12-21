/// <reference types="vite/client" />

/**
 * The app's semantic version, MAJOR.MINOR.PATCH: the release's own in a release build, else the
 * latest release on the history built (see vite.config.ts, src/platform/buildVersion.ts).
 */
declare const __APP_VERSION__: string;
/** True for any build the Release workflow didn't make: a development build after __APP_VERSION__. */
declare const __APP_DEV_BUILD__: boolean;
/** The build number: the count of commits on the branch built. Not part of the version. Empty without git. */
declare const __APP_BUILD__: string;
/** Short commit hash of the build, with "+" when built from uncommitted changes. Empty without git. */
declare const __APP_COMMIT__: string;

/** The licences of the bundled third-party code, written by the build (scripts/licenses.mjs, #388). */
declare module "virtual:licenses" {
  const entries: Array<{ title: string; text: string }>;
  export default entries;
}
