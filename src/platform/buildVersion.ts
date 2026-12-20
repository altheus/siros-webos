/**
 * Which version a build carries (vite.config.ts). Used by the build, not the app.
 *
 * A release build is given its version by the Release workflow in HOPPER_VERSION, worked out from
 * the merged pull requests' Release note lines (scripts/release-notes.mjs --print-version). Any
 * other build (`npm run build`, `npm run dev`, CI, `npm run webos:deploy`) is a development build:
 * it carries the latest full release on its history (the highest tag vX.Y.Z, candidates left out),
 * and the app labels it a dev build after that release. Without tags (a shallow clone, a source
 * archive) it falls back to package.json's version, a fixed placeholder (0.0.0) that is no longer
 * where releases are numbered.
 */
export function resolveBuildVersion(input: { hopperVersion?: string; tags: string[]; packageVersion: string }): { version: string; dev: boolean } {
  const given = input.hopperVersion?.trim();
  if (given) {
    if (!/^\d+\.\d+\.\d+$/.test(given)) throw new Error(`HOPPER_VERSION must be MAJOR.MINOR.PATCH, not ${given}`);
    return { version: given, dev: false };
  }
  const released = input.tags
    .map(tag => /^v(\d+)\.(\d+)\.(\d+)$/.exec(tag.trim()))
    .filter((match): match is RegExpExecArray => match !== null)
    .map(match => [Number(match[1]), Number(match[2]), Number(match[3])])
    .sort((a, b) => b[0] - a[0] || b[1] - a[1] || b[2] - a[2]);
  if (released.length) return { version: released[0].join("."), dev: true };
  if (!/^\d+\.\d+\.\d+$/.test(input.packageVersion)) throw new Error(`package.json version must be MAJOR.MINOR.PATCH, not ${input.packageVersion}`);
  return { version: input.packageVersion, dev: true };
}
