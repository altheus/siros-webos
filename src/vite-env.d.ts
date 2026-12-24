/// <reference types="vite/client" />

/**
 * The app's semantic version, MAJOR.MINOR.PATCH: the release's own in a release build, else the
 * latest release on the history built (see vite.config.ts, src/platform/buildVersion.ts).
 */
declare const __APP_VERSION__: string;
/** True below version 1.0.0. */
declare const __APP_BETA__: boolean;
/** The build number: the count of commits on the branch built. Not part of the version. Empty without git. */
declare const __APP_BUILD__: string;
/** Short commit hash of the build, with "+" when built from uncommitted changes. Empty without git. */
declare const __APP_COMMIT__: string;

/** The licences of the bundled third-party code, written by the build (scripts/licenses.mjs, #388). */
declare module "virtual:licenses" {
  const entries: Array<{ title: string; text: string }>;
  export default entries;
}
