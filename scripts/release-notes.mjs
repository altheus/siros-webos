#!/usr/bin/env node
// Writes the draft release notes for a Hopper release (Markdown, to stdout).
//
//   node scripts/release-notes.mjs --version 0.3.331 [--previous v0.3.300] [--ipk name.ipk] [--prerelease]
//
// The notes list the pull requests merged into main since the previous full release: the newest
// published release that is not a pre-release (or the start of history for the first release).
// Release candidates are pre-releases, so a candidate's notes, and the release it becomes, cover
// everything since the last full release. With --prerelease the notes start with a candidate
// banner, numbered after the candidates made since then (drafts included), and a link to what changed since
// the last one, between <!-- candidate --> markers that the Promote workflow removes. Each pull request's "## Release note" section
// (.github/pull_request_template.md) gives its line and section:
//   New: ... / Changed: ...   -> New and improved
//   Fixed: ...                -> Fixed
//   None                      -> Behind the scenes, under the pull request's title
// A pull request whose change is worth leading the release with also has a "## Highlight"
// section: one or two sentences for viewers, gathered under Highlights for the maintainer to
// trim to the two or three that matter most. Without any, Highlights keeps its placeholder.
// A pull request without one (older ones) is sorted by its labels and those of the issues it
// closes or is part of: bug -> Fixed, enhancement or accessibility -> New and improved, a title
// starting "Fix" -> Fixed, anything else -> Behind the scenes.
//
// Needs the GitHub CLI (`gh`), signed in or given GH_TOKEN, and a clone with full history.
import { execFileSync } from "node:child_process";

const args = Object.fromEntries(process.argv.slice(2).reduce((pairs, arg, i, all) => {
  if (arg.startsWith("--")) pairs.push([arg.slice(2), all[i + 1] && !all[i + 1].startsWith("--") ? all[i + 1] : "true"]);
  return pairs;
}, []));
const version = args.version;
if (!version) { console.error("--version is required"); process.exit(1); }

const run = (cmd, cmdArgs) => execFileSync(cmd, cmdArgs, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const repo = process.env.GITHUB_REPOSITORY || run("gh", ["repo", "view", "--json", "nameWithOwner", "--jq", ".nameWithOwner"]);
const api = path => JSON.parse(run("gh", ["api", path]));

// Published releases whose tag is on HEAD's history, newest first. Drafts have no tag yet.
const isAncestor = (tag, of = "HEAD") => {
  try { run("git", ["merge-base", "--is-ancestor", tag, of]); return true; } catch { return false; }
};
// A failed query stops the script: guessing would start the notes at the wrong release.
// The list is needed to find the previous release and to number a candidate.
const needsReleaseList = !args.previous || args.prerelease === "true";
const releases = !needsReleaseList ? [] : JSON.parse(run("gh", ["api", "--paginate", "--slurp", `repos/${repo}/releases?per_page=100`])).flat();
const published = releases
  .filter(release => !release.draft && release.tag_name.startsWith("v") && isAncestor(release.tag_name))
  .sort((a, b) => Date.parse(b.published_at) - Date.parse(a.published_at));

// The previous release: the newest published release that is not a pre-release, unless given.
// Release candidates are pre-releases, so every candidate, and the release itself, lists
// everything since the last full release.
let previous = args.previous;
if (!previous) {
  previous = published.find(release => !release.prerelease)?.tag_name ?? "";
  if (!previous && !published.length) {
    try { previous = run("git", ["describe", "--tags", "--abbrev=0", "--match", "v*", "HEAD"]); } catch { previous = ""; }
  }
}
// The candidates since then, oldest first: a new candidate is numbered after them. A draft
// candidate counts too (a deleted one doesn't): it has no tag yet, so it is placed by the commit
// it was built from (`--target` in release.yml).
const candidateRef = release => release.draft ? release.target_commitish : release.tag_name;
const candidates = releases
  .filter(release => release.prerelease && release.tag_name.startsWith("v") && release.tag_name !== `v${version}` && isAncestor(candidateRef(release)) && (!previous || isAncestor(previous, candidateRef(release))))
  .sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at));
const candidate = args.prerelease === "true";
const range = previous ? `${previous}..HEAD` : "HEAD";

// Pull requests merged on main's first-parent line: merge commits, or squash commits ending "(#n)".
const subjects = run("git", ["log", "--first-parent", "--pretty=%s", range]).split("\n").filter(Boolean);
const numbers = [];
for (const subject of subjects) {
  const match = subject.match(/^Merge pull request #(\d+)/) ?? subject.match(/\(#(\d+)\)$/);
  if (match && !numbers.includes(Number(match[1]))) numbers.push(Number(match[1]));
}

const issueLabels = new Map();
const labelsOfIssue = number => {
  if (!issueLabels.has(number)) {
    try { issueLabels.set(number, api(`repos/${repo}/issues/${number}`).labels.map(label => label.name)); } catch { issueLabels.set(number, []); }
  }
  return issueLabels.get(number);
};

/** The first line of the body's "## Release note" section, without HTML comments. */
function releaseNote(body) {
  const section = body.replace(/<!--[\s\S]*?-->/g, "").match(/^##\s*Release note\s*$([\s\S]*?)(?=^##\s|(?![\s\S]))/im);
  const line = section?.[1].split("\n").map(text => text.trim()).find(Boolean);
  if (!line) return null;
  if (/^none\.?$/i.test(line)) return { kind: "none" };
  const typed = line.match(/^(new|changed|fixed)\s*:\s*(.+)$/i);
  if (!typed) return { kind: "new", text: line };
  // "New: a title …" reads as "A title …" in the notes.
  const text = typed[2].trim();
  return { kind: typed[1].toLowerCase() === "fixed" ? "fixed" : "new", text: text.charAt(0).toUpperCase() + text.slice(1) };
}

/** The body's "## Highlight" section as one paragraph, without HTML comments; null when absent or "None". */
function highlight(body) {
  const section = body.replace(/<!--[\s\S]*?-->/g, "").match(/^##\s*Highlight\s*$([\s\S]*?)(?=^##\s|(?![\s\S]))/im);
  const text = section?.[1].split("\n").map(line => line.trim()).filter(Boolean).join(" ");
  return text && !/^none\.?$/i.test(text) ? text : null;
}

const sections = { new: [], fixed: [], behind: [], highlights: [] };
for (const number of numbers.sort((a, b) => a - b)) {
  let pr;
  try { pr = api(`repos/${repo}/pulls/${number}`); } catch { continue; }
  if (!pr.merged_at) continue;
  const linked = [...(pr.body ?? "").matchAll(/\b(?:Fixes|Closes|Resolves|Part of)\s+#(\d+)/gi)].map(m => Number(m[1]));
  const labels = new Set([...pr.labels.map(label => label.name), ...linked.flatMap(labelsOfIssue)]);
  const title = pr.title.replace(/\s*\(#\d+(?:,\s*#\d+)*\)\s*$/, "").trim();
  const closes = [...new Set(linked)].map(n => `#${n}`).join(", ");
  const refs = `(#${number}${closes ? `; ${closes}` : ""})`;
  const lead = highlight(pr.body ?? "");
  if (lead) sections.highlights.push(`- ${lead} ${refs}`);
  const note = releaseNote(pr.body ?? "");
  if (note) {
    if (note.kind === "fixed") sections.fixed.push(`- ${note.text} ${refs}`);
    else if (note.kind === "none") sections.behind.push(`- ${title} ${refs}`);
    else sections.new.push(`- ${note.text} ${refs}`);
    continue;
  }
  const line = `- ${title} ${refs}`;
  if (labels.has("bug")) sections.fixed.push(line);
  else if (labels.has("enhancement") || labels.has("accessibility")) sections.new.push(line);
  else if (/^fix\b/i.test(title)) sections.fixed.push(line);
  else sections.behind.push(line);
}

const ipk = args.ipk || `com.hopperapp.hopper_${version}_all.ipk`;
const out = [];
if (candidate) {
  // The Promote workflow removes everything between these markers when the candidate becomes the release.
  out.push(
    "<!-- candidate -->",
    `> **Release candidate ${candidates.length + 1}.** A test build of the next release. Please report problems in the app (Settings → Diagnostics → Report a Problem) or in an issue.`,
    ""
  );
  const last = candidates[candidates.length - 1];
  if (last) out.push(`**Changed since ${last.name || last.tag_name}:** https://github.com/${repo}/compare/${candidateRef(last)}...v${version}`, "");
  out.push("<!-- /candidate -->", "");
}
out.push("## Highlights", "");
if (sections.highlights.length) {
  out.push("<!-- Before publishing: keep the two or three that matter most, drop the PR numbers if you like, and delete this comment. -->", "", ...sections.highlights, "");
} else {
  out.push("<!-- Before publishing: two or three lines on what viewers will notice. Delete this comment. -->", "");
}
if (sections.new.length) out.push("## New and improved", "", ...sections.new, "");
if (sections.fixed.length) out.push("## Fixed", "", ...sections.fixed, "");
if (sections.behind.length) out.push("<details><summary>Behind the scenes</summary>", "", ...sections.behind, "", "</details>", "");
if (!numbers.length) out.push("No pull requests were merged since the previous release.", "");
out.push(
  "## Install",
  "",
  "Hopper is not in the LG Content Store yet. To sideload it, the TV needs LG's **Developer Mode** app turned on (see [CONTRIBUTING.md](https://github.com/" + repo + "/blob/main/CONTRIBUTING.md) for setting up a TV). Then, from a computer with the [webOS CLI](https://webostv.developer.lge.com/develop/tools/cli-installation):",
  "",
  "```sh",
  `ares-install --device <your TV> ${ipk}`,
  "```",
  "",
  "An install over an earlier sideloaded Hopper keeps the sign-in. Developer Mode switches off after 50 hours unless its session is extended in the Developer Mode app; sideloaded apps stop opening until it is.",
  "",
  `Check the download against \`SHA256SUMS\`: \`sha256sum -c SHA256SUMS\`.`,
  ""
);
if (previous) out.push(`**All changes:** https://github.com/${repo}/compare/${previous}...v${version}`, "");
process.stdout.write(out.join("\n"));
