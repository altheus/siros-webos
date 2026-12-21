/**
 * The link behind Settings → Support & About → Report a Problem (#234): Hopper's GitHub bug form with
 * the facts that are hard to look up on a TV already filled in: the app version with its build
 * number and commit (#339), the TV's model and webOS version, and this launch's playback summary
 * (#269, `core/playbackSummary`).
 * Never the server address, account or logs. Hopper sends nothing: the viewer opens the link on
 * their phone, reads what it filled in and submits the form themselves.
 */
import { versionLabel } from "./appVersion";

export const BUG_FORM_URL = "https://github.com/wjbeckett/hopper-webos/issues/new";

/**
 * The longest link the QR code is asked to hold. A code at error correction M holds 2,331 bytes;
 * this leaves room, and a phone reads a smaller code more easily.
 */
export const MAX_REPORT_URL = 2000;

type App = { version: string; dev?: boolean; build?: string; commit?: string };

function build(app: App, tv: string, details: string[]) {
  const params = new URLSearchParams({ template: "bug_report.yml", hopper: versionLabel(app) });
  if (tv) params.set("tv", tv);
  if (details.length) params.set("playback", details.join("\n"));
  return `${BUG_FORM_URL}?${params.toString()}`;
}

/**
 * The bug form's link. Summary lines that don't fit go first: the oldest plan or event, then the
 * rest, so the TV's HDR answer and what was sent to Silo stay longest.
 */
export function reportProblemUrl(app: App, tv: string, details: string[] = []): string {
  let kept = [...details];
  let url = build(app, tv, kept);
  while (url.length > MAX_REPORT_URL && kept.length) {
    const oldest = kept.findIndex(line => line.startsWith("Plan ") || line.startsWith("Event "));
    kept = oldest >= 0 ? kept.filter((_, index) => index !== oldest) : kept.slice(0, -1);
    url = build(app, tv, kept);
  }
  return url;
}
