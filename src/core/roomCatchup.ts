/**
 * How a Watch Party member keeps its playhead on the room (#329), ported from Android's
 * `RoomCatchup.kt`, which every Silo client shares (`watch-party-synchronization.md`, "Drift
 * correction").
 *
 * Drift is room position minus local position: positive means this member is behind and speeds
 * up. Drift a playing member can absorb is closed with a small temporary rate rather than a seek,
 * because a seek outside the buffer rebuilds the stream. The rate is a correction, never a speed
 * the viewer chose: it is not saved or shown, and it returns to exactly 1x.
 */
import type { TransportAction } from "../api/watchPartySocket";

/** The room position a member follows: the latest command it applied. Snapshots never replace it. */
export type RoomReference = {
  /** The room position at `executeAtServerMs`. */
  positionSeconds: number;
  executeAtServerMs: number;
  /** While true the room advances from there at 1x. */
  playing: boolean;
};

/** The room position at server time `serverNowMs`. */
export function referencePositionAt(reference: RoomReference, serverNowMs: number): number {
  const elapsed = reference.playing ? Math.max(0, serverNowMs - reference.executeAtServerMs) / 1000 : 0;
  return Math.max(0, reference.positionSeconds + elapsed);
}

/** No correction starts below this drift. */
export const DEADBAND_SECONDS = 0.4;
/** A running nudge ends within this drift. */
export const SETTLE_SECONDS = 0.1;
/** Only above this drift does a playing member seek. */
export const HARD_SEEK_SECONDS = 5;
/**
 * The host seeks above this instead: the server takes a host report more than 2 s off the room as
 * the host's decision and moves everyone to it, so a host must not stay that far off while nudging.
 */
export const HOST_COMMAND_SEEK_SECONDS = 2;
/** Above this a member that isn't playing seeks, but only to a target reachable in place. */
export const PAUSED_SEEK_SECONDS = 1;
export const RATE_MIN_DELTA = 0.01;
export const RATE_MAX_DELTA = 0.04;
/** The rate delta before clamping is |drift| / this. */
export const RATE_GAIN_SECONDS = 25;
/** The drift loop waits this long after a command or seek settled. */
export const LOOP_SETTLE_MS = 1_000;
export const LOOP_INTERVAL_MS = 500;
/** A player that ignores the rate aims its correction seeks at most this far ahead: the host band. */
export const FALLBACK_MAX_LEAD_SECONDS = HOST_COMMAND_SEEK_SECONDS;
/** Correction seeks that keep missing back off up to this. */
export const FALLBACK_MAX_INTERVAL_MS = 16_000;
const STEPS_PER_UNIT = 200; // 1 / 0.005

/** `1 + sign(d) * clamp(|d| / 25, 0.01, 0.04)`, in steps of 0.005. Zero or non-finite drift is exactly 1x. */
export function rateFor(driftSeconds: number): number {
  if (!Number.isFinite(driftSeconds) || driftSeconds === 0) return 1;
  const delta = Math.min(RATE_MAX_DELTA, Math.max(RATE_MIN_DELTA, Math.abs(driftSeconds) / RATE_GAIN_SECONDS));
  const steps = Math.round(delta * STEPS_PER_UNIT);
  return (STEPS_PER_UNIT + (driftSeconds > 0 ? steps : -steps)) / STEPS_PER_UNIT;
}

export type CatchupDecision =
  /** Seek to the target now, whatever it costs. */
  | { kind: "seek" }
  /** Seek in place when the target is buffered; otherwise a budgeted reload. */
  | { kind: "seek-or-reload" }
  /** Close the drift with a temporary rate; no seek. */
  | { kind: "nudge"; rate: number }
  | { kind: "none" };

export type CommandFacts = {
  action: TransportAction;
  driftSeconds: number;
  /** This player is actually advancing. */
  memberPlaying: boolean;
  /** The command leaves the room playing. */
  commandPlays: boolean;
  /** The player can reach the target without rebuilding its stream. */
  targetReachableInPlace: boolean;
  /** This player wants to play but may not be advancing yet. Defaults to `memberPlaying`. */
  memberIntendsToPlay?: boolean;
  /** This player honours a playback rate. */
  rateCapable?: boolean;
  host?: boolean;
};

/** How to apply a command when it executes; `driftSeconds` is measured then. */
export function decideCommand(facts: CommandFacts): CatchupDecision {
  const { action, driftSeconds, memberPlaying, commandPlays, targetReachableInPlace } = facts;
  const intends = facts.memberIntendsToPlay ?? memberPlaying;
  const rateCapable = facts.rateCapable ?? true;
  // A seek is a room barrier: everyone lands on the same frame.
  if (action === "seek") return { kind: "seek" };
  const drift = Math.abs(driftSeconds);
  const hardSeek = facts.host ? HOST_COMMAND_SEEK_SECONDS : HARD_SEEK_SECONDS;
  const inPlaceSeek = drift > PAUSED_SEEK_SECONDS && targetReachableInPlace;
  if (action === "play" && commandPlays && memberPlaying) {
    if (drift <= DEADBAND_SECONDS) return { kind: "none" };
    if (drift > hardSeek) return { kind: "seek-or-reload" };
    if (rateCapable) return { kind: "nudge", rate: rateFor(driftSeconds) };
    if (inPlaceSeek) return { kind: "seek" };
    // A player that can neither nudge nor seek in place would never converge; the budget paces the rebuild.
    return drift > PAUSED_SEEK_SECONDS ? { kind: "seek-or-reload" } : { kind: "none" };
  }
  // Wants to play but isn't advancing yet: a large gap still goes through the reload budget.
  if (action === "play" && commandPlays && intends) {
    if (drift > hardSeek) return { kind: "seek-or-reload" };
    return inPlaceSeek ? { kind: "seek" } : { kind: "none" };
  }
  // A pause, or a play this member starts from rest: the loop corrects the rest once playing.
  return drift > hardSeek || inPlaceSeek ? { kind: "seek" } : { kind: "none" };
}

export type FallbackStep = { leadSeconds: number; intervalMs: number };

/**
 * After a correction seek on a player that ignores the rate: the room kept playing while it
 * travelled, so the drift now is the shortfall it left. The next seek aims ahead by the lead so
 * far plus that shortfall (never behind, at most the host band). A seek that left more than 1 s
 * doubles the wait before the next, up to 16 s; one that converged resets it.
 */
export function fallbackAfterSeek(leadSeconds: number, intervalMs: number, driftSeconds: number): FallbackStep {
  if (!Number.isFinite(driftSeconds)) return { leadSeconds, intervalMs };
  const lead = Math.min(FALLBACK_MAX_LEAD_SECONDS, Math.max(0, leadSeconds + driftSeconds));
  const interval = Math.abs(driftSeconds) <= PAUSED_SEEK_SECONDS ? LOOP_SETTLE_MS : Math.min(FALLBACK_MAX_INTERVAL_MS, intervalMs * 2);
  return { leadSeconds: lead, intervalMs: interval };
}

/**
 * The drift loop's step: a nudge, exactly 1x, or a seek on a player that ignores the rate (and
 * then only to a target reachable in place: the loop never rebuilds the stream). A running nudge
 * goes on until within 0.1 s; a new one starts only beyond 0.4 s.
 */
export function loopDecision(driftSeconds: number, nudging: boolean, rateCapable = true, targetReachableInPlace = false): CatchupDecision {
  const drift = Math.abs(driftSeconds);
  if (!rateCapable) return drift > PAUSED_SEEK_SECONDS && targetReachableInPlace ? { kind: "seek" } : { kind: "none" };
  const correct = nudging ? drift > SETTLE_SECONDS : drift > DEADBAND_SECONDS;
  return correct ? { kind: "nudge", rate: rateFor(driftSeconds) } : { kind: "none" };
}

/** A reload counts as landed while playback is at most this far past its target. */
const LANDED_AHEAD_SECONDS = 2;

/**
 * Corrections that must load new media. The viewer lands late by the load time, so without a
 * budget a slow link chases the advancing room for ever. One reload at a time; the next waits 10 s
 * after the previous one started playing, doubling to 60 s until the viewer converges, and each
 * aims ahead by the previous load time (at most 10 s). Room seeks never go through it.
 */
export class RoomReloadBudget {
  targetSeconds: number | null = null;
  private loadStarted = false;
  private startedAtMs = 0;
  private nextAllowedAtMs = 0;
  private attempts = 0;
  private leadSeconds = 0;

  constructor(
    private readonly minIntervalMs = 10_000,
    private readonly maxIntervalMs = 60_000,
    private readonly staleMs = 30_000,
    private readonly maxLeadSeconds = 10
  ) {}

  get inFlight(): boolean {
    return this.targetSeconds != null;
  }

  /** A reload that hasn't landed within 30 s: treat it as finished. */
  stale(nowMs: number): boolean {
    return this.targetSeconds != null && nowMs - this.startedAtMs >= this.staleMs;
  }

  allowed(nowMs: number): boolean {
    return this.targetSeconds != null ? nowMs - this.startedAtMs >= this.staleMs : nowMs >= this.nextAllowedAtMs;
  }

  /** Records a reload toward `roomSeconds`; returns where to aim it. */
  begin(roomSeconds: number, nowMs: number, durationSeconds?: number): number {
    let target = roomSeconds + this.leadSeconds;
    if (durationSeconds != null && durationSeconds > 0) target = Math.min(target, Math.max(roomSeconds, durationSeconds));
    this.targetSeconds = target;
    this.loadStarted = false;
    this.startedAtMs = nowMs;
    this.attempts += 1;
    this.nextAllowedAtMs = nowMs + this.staleMs;
    return target;
  }

  noteLoading() {
    if (this.targetSeconds != null) this.loadStarted = true;
  }

  /** Whether playback at `localSeconds` is the reload playing. */
  landed(localSeconds: number): boolean {
    if (this.targetSeconds == null || !this.loadStarted) return false;
    const offset = localSeconds - this.targetSeconds;
    return offset >= -DEADBAND_SECONDS && offset <= LANDED_AHEAD_SECONDS;
  }

  /** The reload is playing: remember its load time and space the next. */
  land(nowMs: number) {
    if (this.targetSeconds == null) return;
    this.leadSeconds = Math.min(this.maxLeadSeconds, Math.max(0, (nowMs - this.startedAtMs) / 1000));
    this.targetSeconds = null;
    this.nextAllowedAtMs = nowMs + this.backoffMs();
  }

  /** Refused or superseded: space the next. */
  abandon(nowMs: number) {
    this.targetSeconds = null;
    this.nextAllowedAtMs = nowMs + this.backoffMs();
  }

  /** Went stale without landing: a replacement may start at once; the attempt count stands. */
  expire(nowMs: number) {
    this.targetSeconds = null;
    this.loadStarted = false;
    this.nextAllowedAtMs = nowMs;
  }

  /** The viewer reached the room: the next drift starts a fresh backoff. */
  settle() {
    this.attempts = 0;
    this.nextAllowedAtMs = 0;
  }

  /** A quality change starts the pacing over. */
  reset() {
    this.targetSeconds = null;
    this.loadStarted = false;
    this.attempts = 0;
    this.nextAllowedAtMs = 0;
    this.leadSeconds = 0;
  }

  private backoffMs(): number {
    let interval = this.minIntervalMs;
    for (let i = 1; i < this.attempts; i += 1) interval = Math.min(this.maxIntervalMs, interval * 2);
    return interval;
  }
}
