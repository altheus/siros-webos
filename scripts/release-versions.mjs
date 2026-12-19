// Which releases count when the Release workflow makes notes and names a release candidate (#339).
// Pure functions, shared by scripts/release-notes.mjs and its tests (release-versions.test.mjs).
//
// Releases are numbered MAJOR.MINOR.PATCH from 1.3.0 and tagged v1.3.0; a candidate for it is
// tagged v1.3.0-rc.1, v1.3.0-rc.2 and so on. Releases before 1.3.0 were tagged
// v<major>.<minor>.<commit count> (v1.0.518, v1.2.670), which reads as the same shape, so they
// sort below 1.3.0 without a special case.

/** A tag's version, or null for a tag that isn't one: "v1.3.0" or "v1.3.0-rc.2". */
export function parseTag(tag) {
  const match = /^v(\d+)\.(\d+)\.(\d+)(?:-rc\.(\d+))?$/.exec(tag ?? "");
  if (!match) return null;
  return { major: Number(match[1]), minor: Number(match[2]), patch: Number(match[3]), rc: match[4] === undefined ? null : Number(match[4]) };
}

/** Compares two MAJOR.MINOR.PATCH versions, or tags, by number: negative when a comes first. */
export function compareVersions(a, b) {
  const left = parseTag(a.startsWith("v") ? a : `v${a}`);
  const right = parseTag(b.startsWith("v") ? b : `v${b}`);
  if (!left || !right) throw new Error(`not a version: ${!left ? a : b}`);
  // A candidate comes before its release.
  const rc = left.rc === right.rc ? 0 : left.rc === null ? 1 : right.rc === null ? -1 : left.rc - right.rc;
  return left.major - right.major || left.minor - right.minor || left.patch - right.patch || rc;
}

/**
 * The previous full release for `version`: the published release, not a pre-release and not a
 * candidate tag, with the highest version below `version`, whose tag is on the history being
 * released (`onHistory(tag)`). By version, not by date or tag order. Null when there is none.
 */
export function previousRelease(releases, version, onHistory = () => true) {
  const full = releases.filter(release => {
    const tag = parseTag(release.tag_name);
    return !release.draft && !release.prerelease && tag && tag.rc === null && compareVersions(release.tag_name, version) < 0 && onHistory(release.tag_name);
  });
  full.sort((a, b) => compareVersions(b.tag_name, a.tag_name));
  return full[0] ?? null;
}

/**
 * The candidates already made for `version` (tags v<version>-rc.N), drafts included, lowest
 * number first. A deleted one no longer counts.
 */
export function candidatesFor(releases, version) {
  return releases
    .filter(release => release.tag_name.startsWith(`v${version}-rc.`) && parseTag(release.tag_name)?.rc != null)
    .sort((a, b) => parseTag(a.tag_name).rc - parseTag(b.tag_name).rc);
}

/** The next candidate's number for `version`: one more than the highest so far. */
export function nextCandidate(releases, version) {
  const made = candidatesFor(releases, version);
  return made.length ? parseTag(made[made.length - 1].tag_name).rc + 1 : 1;
}
