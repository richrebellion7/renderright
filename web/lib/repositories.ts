// Repository selection (Section 3/10) — Cursor/VS Code "Open Folder" model, never a
// clone/OAuth flow. Scans a configured local root directory (or small set of them, via
// the REPO_ROOTS environment variable) for immediate subdirectories containing a .git
// folder, and labels each with the capability tier it can actually deliver this run.
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { RepositorySummary } from './types';

const WEB_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

/**
 * Defaults to the renderright monorepo's own parent directory when REPO_ROOTS isn't
 * set — in this project's actual layout that directory contains exactly the
 * renderright checkout itself, which is enough to demonstrate the picker against a
 * real, already-checked-out repository without requiring extra setup. A real deployment
 * would set REPO_ROOTS to wherever a user's other projects actually live.
 */
function getConfiguredRoots(): string[] {
  const configured = process.env.REPO_ROOTS;
  if (configured) {
    return configured
      .split(',')
      .map((entry) => entry.trim())
      .filter(Boolean);
  }
  return [join(WEB_ROOT, '..', '..')];
}

function isGitRepository(path: string): boolean {
  return existsSync(join(path, '.git'));
}

/**
 * The one stable, known marker that distinguishes "the repository the deterministic
 * backend was actually built against" (Code Intelligence's resolvers, Repair's
 * strategies) from any other local repository — checking for it here is purely
 * informational labeling, not a capability the pipeline itself branches on; the
 * pipeline's own behavior (Locating naturally failing for an unrecognized structure)
 * already produces the honest "Visual Detection Only" degradation on its own.
 */
function hasKnownPlaygroundStructure(repositoryPath: string): boolean {
  return existsSync(join(repositoryPath, 'playground', 'src', 'components', 'ProductCard.tsx'));
}

function getCurrentBranch(repositoryPath: string): string {
  try {
    return execFileSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], {
      cwd: repositoryPath,
      stdio: ['ignore', 'pipe', 'ignore'],
    })
      .toString()
      .trim();
  } catch {
    return 'unknown';
  }
}

export function listLocalRepositories(): RepositorySummary[] {
  const summaries: RepositorySummary[] = [];

  for (const root of getConfiguredRoots()) {
    if (!existsSync(root)) continue;

    let entries: string[];
    try {
      entries = readdirSync(root);
    } catch {
      continue;
    }

    for (const entry of entries) {
      const candidatePath = join(root, entry);
      let isDirectory = false;
      try {
        isDirectory = statSync(candidatePath).isDirectory();
      } catch {
        continue;
      }
      if (!isDirectory || !isGitRepository(candidatePath)) continue;

      const isFullAnalysis = hasKnownPlaygroundStructure(candidatePath);
      summaries.push({
        name: entry,
        path: candidatePath,
        currentBranch: getCurrentBranch(candidatePath),
        capabilityTier: isFullAnalysis ? 'full-analysis' : 'visual-detection-only',
        suggestedLocalUrl: isFullAnalysis ? 'http://localhost:5173' : undefined,
      });
    }
  }

  return summaries;
}
