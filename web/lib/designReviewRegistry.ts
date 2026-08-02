// In-memory, single-process registry for a run's Design Review category events — the
// same globalThis-anchored pattern as runRegistry.ts (Next.js's dev-mode per-route
// module bundling means a plain module-level variable can end up duplicated across
// routes; globalThis is the one thing genuinely shared within the process).
import type { DesignReviewCategoryEvent } from './types';

interface LiveDesignReview {
  events: DesignReviewCategoryEvent[];
  subscribers: Set<(event: DesignReviewCategoryEvent) => void>;
  done: boolean;
}

const REGISTRY_KEY = Symbol.for('renderright.web.liveDesignReviews');

type GlobalWithRegistry = typeof globalThis & { [REGISTRY_KEY]?: Map<string, LiveDesignReview> };

function getRegistry(): Map<string, LiveDesignReview> {
  const g = globalThis as GlobalWithRegistry;
  if (!g[REGISTRY_KEY]) {
    g[REGISTRY_KEY] = new Map<string, LiveDesignReview>();
  }
  return g[REGISTRY_KEY];
}

export function registerDesignReview(runId: string): void {
  getRegistry().set(runId, { events: [], subscribers: new Set(), done: false });
}

export function recordDesignReviewEvent(runId: string, event: DesignReviewCategoryEvent): void {
  const run = getRegistry().get(runId);
  if (!run) return;
  run.events.push(event);
  for (const subscriber of run.subscribers) {
    subscriber(event);
  }
}

export function markDesignReviewDone(runId: string): void {
  const run = getRegistry().get(runId);
  if (run) run.done = true;
}

export function subscribeToDesignReview(
  runId: string,
  onEvent: (event: DesignReviewCategoryEvent) => void,
  onDone: () => void,
): () => void {
  const run = getRegistry().get(runId);
  if (!run) {
    onDone();
    return () => {};
  }

  for (const event of run.events) {
    onEvent(event);
  }
  if (run.done) {
    onDone();
    return () => {};
  }

  const wrapped = (event: DesignReviewCategoryEvent): void => onEvent(event);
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
