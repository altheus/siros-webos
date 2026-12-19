/// <reference types="vite/client" />

/** The app's semantic version, MAJOR.MINOR.PATCH, from package.json (see vite.config.ts). */
declare const __APP_VERSION__: string;
/** The build number: the count of commits on the branch built. Not part of the version. Empty without git. */
declare const __APP_BUILD__: string;
/** Short commit hash of the build, with "+" when built from uncommitted changes. Empty without git. */
declare const __APP_COMMIT__: string;
