import { getDeviceId } from "../platform/device";
import type { Session } from "../types";
import { responseError } from "./errors";
import { ensureAccessToken, refreshSession, v2Url } from "./silo";
import { summariesSettled } from "./playback";

export type PlaybackLearnedLimit = { kbps: number; observed_at: string; expires_at: string };
export type PlaybackSample = { kbps: number; measured_at: string };
export type PlaybackProbeReading = { kbps: number; lower_bound: boolean; measured_at: string; transport: string };
export type PlaybackConnection = {
  connection: string;
  learned_limit: PlaybackLearnedLimit | null;
  playback_sample?: PlaybackSample;
  probe?: PlaybackProbeReading;
  auto_budget_kbps?: number;
  /**
   * With `connection_recovery_v1`, while a first-strike learned limit is active: when an automatic
   * speed test may try to clear it (RFC 3339).
   */
  retest_after?: string;
};

type ConnectionListener = (session: Session, connection: PlaybackConnection) => void;
const connectionListeners = new Set<ConnectionListener>();

/** Every connection read, wherever it was made (the automatic speed test follows `retest_after`). */
export function onConnectionRead(listener: ConnectionListener) {
  connectionListeners.add(listener);
}

const authHeaders = (session: Session): Record<string, string> => ({
  Accept: "application/json",
  Authorization: `Bearer ${session.accessToken}`,
  ...(session.profileId ? { "X-Profile-Id": session.profileId } : {}),
  ...(session.profileToken ? { "X-Profile-Token": session.profileToken } : {}),
  "X-Silo-Device-Id": getDeviceId()
});

async function exchange(session: Session, path: string, init: RequestInit): Promise<Response> {
  await ensureAccessToken(session);
  let response = await fetch(v2Url(session, path), { ...init, headers: { ...authHeaders(session), ...(init.headers as Record<string, string> | undefined) } });
  if (response.status === 401 && session.refreshToken && !path.startsWith("/auth")) {
    await refreshSession(session);
    response = await fetch(v2Url(session, path), { ...init, headers: { ...authHeaders(session), ...(init.headers as Record<string, string> | undefined) } });
  }
  return response;
}

export async function getPlaybackConnection(session: Session): Promise<PlaybackConnection> {
  // The ending plan's summary can change what the server holds for this connection (#317).
  await summariesSettled();
  const response = await exchange(session, "/playback/connection", {});
  if (!response.ok) throw await responseError("/playback/connection", response);
  const connection = await response.json() as PlaybackConnection;
  for (const listener of connectionListeners) {
    try { listener(session, connection); } catch { /* a listener never fails the read */ }
  }
  return connection;
}

export async function resetLearnedLimit(session: Session): Promise<void> {
  const response = await exchange(session, "/playback/connection/learned-limit", { method: "DELETE" });
  if (!response.ok && response.status !== 204) throw await responseError("/playback/connection/learned-limit", response);
}

const PROBE_BYTES = 16_000_000;
const PROBE_MAX_MS = 10_000;

export type SpeedTestResult = { kbps: number; saved: boolean };

/**
 * Lets a playback start cut a running test short (#352, core/bandwidthProbe): `started` is when the
 * download began, and `cut()` ends it, keeping what was measured.
 */
export type SpeedTestControl = { started?: number; cut?: () => void; wasCut?: boolean };

/**
 * Downloads the server's probe payload, times it, and reports the result. `manual` is false for
 * the automatic test the app runs in the background (core/bandwidthProbe).
 */
export async function runSpeedTest(session: Session, manual = true, control?: SpeedTestControl): Promise<SpeedTestResult> {
  const started = performance.now();
  if (control) control.started = started;
  const response = await exchange(session, `/playback/bandwidth-probe?size=${PROBE_BYTES}`, {});
  if (!response.ok || !response.body) throw await responseError("/playback/bandwidth-probe", response);
  const reader = response.body.getReader();
  let bytes = 0;
  const timer = setTimeout(() => { void reader.cancel().catch(() => {}); }, PROBE_MAX_MS);
  if (control) control.cut = () => { control.wasCut = true; void reader.cancel().catch(() => {}); };
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done || !value) break;
      bytes += value.byteLength;
      if (performance.now() - started >= PROBE_MAX_MS) { void reader.cancel().catch(() => {}); break; }
    }
  } finally {
    clearTimeout(timer);
  }
  const durationMs = Math.max(1, performance.now() - started);
  if (!bytes) throw new Error("bandwidth-probe: no bytes");
  const kbps = Math.round((bytes * 8) / (durationMs / 1000) / 1000);
  const report = {
    kbps: Math.min(1_000_000, Math.max(100, kbps)),
    bytes,
    duration_ms: Math.round(durationMs),
    transport: "other",
    manual,
    // A test cut short by a playback start stopped early, as one that ran out of time does.
    lower_bound: control?.wasCut ? bytes < PROBE_BYTES : bytes < PROBE_BYTES && durationMs < PROBE_MAX_MS ? false : bytes < PROBE_BYTES
  };
  let saved = true;
  const posted = await exchange(session, "/playback/bandwidth-probe/results", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(report)
  });
  if (!posted.ok && posted.status !== 204) saved = false;
  return { kbps, saved };
}
