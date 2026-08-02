import { existsSync, mkdirSync, appendFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { RunState } from '../types/index.js';

const CORE_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const LOGS_DIR = join(CORE_ROOT, 'logs');

/** One structured log line for a single state-machine transition. */
export interface TransitionLogEntry {
  timestamp: string;
  fromState: RunState;
  toState: RunState;
  event: string;
  payload: unknown;
}

/** A callback notified with every transition as it's logged, in addition to stdout/file output. */
export type TransitionSubscriber = (entry: TransitionLogEntry) => void;

/**
 * Emits one structured JSON line per state transition, to both stdout and a
 * timestamped file under core/logs/. Used by the orchestrator to record every
 * step of a run for later inspection.
 *
 * v1 productization: gains an optional live-subscriber mechanism, additive to its
 * existing file/stdout logging — the web layer uses this to stream transitions to the
 * browser (the Engineering Timeline, Section 12) as they happen. No existing caller's
 * behavior changes: subscribers start empty, and logTransition's file/stdout output is
 * unchanged regardless of whether anything is subscribed.
 */
export class RunLogger {
  private readonly logFilePath: string;
  private readonly subscribers = new Set<TransitionSubscriber>();

  constructor() {
    if (!existsSync(LOGS_DIR)) {
      mkdirSync(LOGS_DIR, { recursive: true });
    }
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    this.logFilePath = join(LOGS_DIR, `run-${timestamp}.log`);
  }

  /** Registers a callback invoked with every subsequent transition. Returns an unsubscribe function. */
  subscribe(subscriber: TransitionSubscriber): () => void {
    this.subscribers.add(subscriber);
    return () => this.subscribers.delete(subscriber);
  }

  /** Records a single transition, writing the same JSON line to stdout, the run's log file, and every live subscriber. */
  logTransition(fromState: RunState, toState: RunState, event: string, payload: unknown): void {
    const entry: TransitionLogEntry = {
      timestamp: new Date().toISOString(),
      fromState,
      toState,
      event,
      payload,
    };
    const line = JSON.stringify(entry);
    console.log(line);
    appendFileSync(this.logFilePath, line + '\n', 'utf8');
    for (const subscriber of this.subscribers) {
      subscriber(entry);
    }
  }

  /** Absolute path to this run's log file, for callers that want to report it (e.g. the CLI). */
  getLogFilePath(): string {
    return this.logFilePath;
  }
}
