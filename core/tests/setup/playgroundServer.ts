import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PLAYGROUND_BASE_URL } from '../../src/engines/screenshot/config.js';

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const READY_TIMEOUT_MS = 60_000;
const POLL_INTERVAL_MS = 500;

async function isReachable(): Promise<boolean> {
  try {
    await fetch(PLAYGROUND_BASE_URL, { signal: AbortSignal.timeout(2000) });
    return true;
  } catch {
    return false;
  }
}

async function waitUntilReachable(): Promise<void> {
  const deadline = Date.now() + READY_TIMEOUT_MS;
  while (Date.now() < deadline) {
    if (await isReachable()) return;
    await delay(POLL_INTERVAL_MS);
  }
  throw new Error(
    `Playground dev server did not become reachable at ${PLAYGROUND_BASE_URL} within ` +
      `${READY_TIMEOUT_MS / 1000}s of starting "npm run dev --workspace=playground".`,
  );
}

/** Kills the spawned npm process and the vite process it started (npm alone leaves vite orphaned). */
function killProcessTree(child: ChildProcess): void {
  if (!child.pid) return;
  if (process.platform === 'win32') {
    try {
      execFileSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
    } catch {
      // Already exited — nothing to do.
    }
  } else {
    try {
      process.kill(-child.pid, 'SIGTERM');
    } catch {
      // Already exited, or not a process group leader — fall back to killing just the child.
      child.kill('SIGKILL');
    }
  }
}

/**
 * Vitest globalSetup: starts the Playground dev server for the whole test run (unless
 * one is already reachable, in which case it's left alone and untouched on teardown),
 * polls until it responds, and returns a teardown that terminates the process tree.
 */
export default async function setup(): Promise<() => Promise<void>> {
  if (await isReachable()) {
    return async () => {
      // Already running before this test run started — not ours to stop.
    };
  }

  const child = spawn('npm', ['run', 'dev', '--workspace=playground'], {
    cwd: REPO_ROOT,
    stdio: 'ignore',
    shell: true,
    detached: process.platform !== 'win32',
  });

  try {
    await waitUntilReachable();
  } catch (error) {
    killProcessTree(child);
    throw error;
  }

  return async () => {
    killProcessTree(child);
  };
}
