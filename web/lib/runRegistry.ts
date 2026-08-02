// In-memory, single-process registry of runs currently executing or recently completed
// in this server process — the live data source for SSE streaming (Section 12/17). Not
// a database (Section 19 stays true: no database anywhere in this product); this is
// purely a broadcast/replay buffer for a run's real transition events while the Node
// process that's actually running the pipeline stays alive. Once a run completes, its
// full record is persisted to JSON (runStore.ts) — that JSON, not this registry, is the
// durable source of truth a later server restart or the Previous Runs page reads from.
//
// Anchored on globalThis rather than a plain module-level variable: Next.js's dev
// server compiles each Route Handler as its own module bundle, so two different routes
// (POST /api/analyze and GET /api/analyze/[runId]/stream) can otherwise end up with two
// separate instances of this module — and therefore two separate, disconnected Maps.
// globalThis is the one thing guaranteed to be shared across every bundle within the
// same Node.js process.
import type { TransitionLogEntry } from './types';

interface LiveRun {
  transitions: TransitionLogEntry[];
  subscribers: Set<(entry: TransitionLogEntry) => void>;
  done: boolean;
}

const REGISTRY_KEY = Symbol.for('renderright.web.liveRuns');

type GlobalWithRegistry = typeof globalThis & { [REGISTRY_KEY]?: Map<string, LiveRun> };

function getRegistry(): Map<string, LiveRun> {
  const g = globalThis as GlobalWithRegistry;
  if (!g[REGISTRY_KEY]) {
    g[REGISTRY_KEY] = new Map<string, LiveRun>();
  }
  return g[REGISTRY_KEY];
}

export function registerRun(runId: string): void {
  getRegistry().set(runId, { transitions: [], subscribers: new Set(), done: false });
}

/** Called by pipeline.ts's onTransition callback as the real pipeline emits each transition. */
export function recordTransition(runId: string, entry: TransitionLogEntry): void {
  const run = getRegistry().get(runId);
  if (!run) return;
  run.transitions.push(entry);
  for (const subscriber of run.subscribers) {
    subscriber(entry);
  }
}

export function markRunDone(runId: string): void {
  const run = getRegistry().get(runId);
  if (run) run.done = true;
}

/** Replays every transition already recorded, then live-streams every subsequent one. Returns an unsubscribe function. */
export function subscribeToRun(
  runId: string,
  onEntry: (entry: TransitionLogEntry) => void,
  onDone: () => void,
): () => void {
  const run = getRegistry().get(runId);
  if (!run) {
    onDone();
    return () => {};
  }

  for (const entry of run.transitions) {
    onEntry(entry);
  }
  if (run.done) {
    onDone();
    return () => {};
  }

  const wrapped = (entry: TransitionLogEntry): void => {
    onEntry(entry);
  };
  run.subscribers.add(wrapped);

  const doneCheckInterval = setInterval(() => {
    if (run.done) {
      clearInterval(doneCheckInterval);
      run.subscribers.delete(wrapped);
      onDone();
    }
  }, 250);

  return () => {
    clearInterval(doneCheckInterval);
    run.subscribers.delete(wrapped);
  };
}

/** Every transition recorded so far for a run — the real source of truth to persist into its JSON record once it finishes. */
export function getRecordedTransitions(runId: string): TransitionLogEntry[] {
  return getRegistry().get(runId)?.transitions ?? [];
}

/** Drops a run's live buffer once it's safely persisted — the JSON file is the durable record from this point on. */
export function forgetRun(runId: string): void {
  getRegistry().delete(runId);
}
