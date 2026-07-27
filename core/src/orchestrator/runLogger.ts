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

/**
 * Emits one structured JSON line per state transition, to both stdout and a
 * timestamped file under core/logs/. Used by the orchestrator to record every
 * step of a run for later inspection.
 */
export class RunLogger {
  private readonly logFilePath: string;

  constructor() {
    if (!existsSync(LOGS_DIR)) {
      mkdirSync(LOGS_DIR, { recursive: true });
    }
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    this.logFilePath = join(LOGS_DIR, `run-${timestamp}.log`);
  }

  /** Records a single transition, writing the same JSON line to stdout and the run's log file. */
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
  }

  /** Absolute path to this run's log file, for callers that want to report it (e.g. the CLI). */
  getLogFilePath(): string {
    return this.logFilePath;
  }
}
