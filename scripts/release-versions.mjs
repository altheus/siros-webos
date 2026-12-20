// Which releases count when the Release workflow makes notes and names a release candidate (#339),
// how a pull request's Release note line reads, and which version a release gets from those lines.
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
 * With `version` null there is no upper bound: the latest full release on that history, which the
 * next version is counted from.
 */
export function previousRelease(releases, version, onHistory = () => true) {
  const full = releases.filter(release => {
    const tag = parseTag(release.tag_name);
    return !release.draft && !release.prerelease && tag && tag.rc === null && (version == null || compareVersions(release.tag_name, version) < 0) && onHistory(release.tag_name);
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

/**
 * The first line of a pull request body's "## Release note" section, without HTML comments, as
 * { kind, text }. kind is "breaking", "new" (New: and Changed:), "fixed" or "none"; a line with no
 * known prefix counts as new. Null when the body has no such line (older pull requests).
 */
export function releaseNote(body) {
  const section = (body ?? "").replace(/<!--[\s\S]*?-->/g, "").match(/^##\s*Release note\s*$([\s\S]*?)(?=^##\s|(?![\s\S]))/im);
  const line = section?.[1].split("\n").map(text => text.trim()).find(Boolean);
  if (!line) return null;
  if (/^none\.?$/i.test(line)) return { kind: "none" };
  const typed = line.match(/^(breaking|new|changed|fixed)\s*:\s*(.+)$/i);
  if (!typed) return { kind: "new", text: line };
  // "New: a title …" reads as "A title …" in the notes.
  const text = typed[2].trim();
  const type = typed[1].toLowerCase();
  return { kind: type === "changed" ? "new" : type, text: text.charAt(0).toUpperCase() + text.slice(1) };
}

/** The body's "## Highlight" section as one paragraph, without HTML comments; null when absent or "None". */
export function highlight(body) {
  const section = (body ?? "").replace(/<!--[\s\S]*?-->/g, "").match(/^##\s*Highlight\s*$([\s\S]*?)(?=^##\s|(?![\s\S]))/im);
  const text = section?.[1].split("\n").map(line => line.trim()).filter(Boolean).join(" ");
  return text && !/^none\.?$/i.test(text) ? text : null;
}

/**
 * The version a release gets, from the previous full release's version and the kinds of the pull
 * requests merged since it ("breaking", "new", "fixed" or "none", as releaseNote reads them):
 *   any breaking            -> major: 1.3.4 -> 2.0.0
 *   else any new or changed -> minor: 1.3.4 -> 1.4.0
 *   else (fixed, none)      -> patch: 1.3.4 -> 1.3.5
 * Null when nothing was merged: there is nothing to release.
 */
export function nextVersion(previous, kinds) {
  if (!kinds.length) return null;
  const tag = parseTag(previous.startsWith("v") ? previous : `v${previous}`);
  if (!tag || tag.rc !== null) throw new Error(`not a release version: ${previous}`);
  if (kinds.includes("breaking")) return `${tag.major + 1}.0.0`;
  // Releases before 1.3.0 were numbered by commit count (1.2.670). A patch bump from one would
  // give 1.2.671, which reads as just another commit-count build. A patch above 99 only happens in
  // that scheme, so the first release after one is a minor bump (1.3.0) whatever it holds.
  if (kinds.includes("new") || tag.patch > 99) return `${tag.major}.${tag.minor + 1}.0`;
  return `${tag.major}.${tag.minor}.${tag.patch + 1}`;
}

/** The next candidate's number for `version`: one more than the highest so far. */
export function nextCandidate(releases, version) {
  const made = candidatesFor(releases, version);
  return made.length ? parseTag(made[made.length - 1].tag_name).rc + 1 : 1;
}
