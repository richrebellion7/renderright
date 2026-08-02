// Per-run JSON persistence (Section 3/19) — no database, no ORM. One file per run under
// web/data/runs/<runId>.json, read/written directly. Sufficient for a single-user local
// demo tool to revisit a completed run afterward (Section 7) and for the Previous Runs
// page (Additional Product Requirement #7).
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { RunRecord } from './types';

const WEB_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const RUNS_DIR = join(WEB_ROOT, 'data', 'runs');

function ensureRunsDir(): void {
  if (!existsSync(RUNS_DIR)) {
    mkdirSync(RUNS_DIR, { recursive: true });
  }
}

function runPath(runId: string): string {
  return join(RUNS_DIR, `${runId}.json`);
}

export function saveRun(record: RunRecord): void {
  ensureRunsDir();
  writeFileSync(runPath(record.runId), JSON.stringify(record, null, 2), 'utf8');
}

export function loadRun(runId: string): RunRecord | undefined {
  const path = runPath(runId);
  if (!existsSync(path)) return undefined;
  return JSON.parse(readFileSync(path, 'utf8')) as RunRecord;
}

/** Every persisted run, newest first — the Previous Runs page's data source. */
export function listRuns(): RunRecord[] {
  ensureRunsDir();
  const files = readdirSync(RUNS_DIR).filter((name) => name.endsWith('.json'));
  const records = files.map((name) => JSON.parse(readFileSync(join(RUNS_DIR, name), 'utf8')) as RunRecord);
  return records.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}
