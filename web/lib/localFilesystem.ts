// Shared local-filesystem primitives (v2 productization, Part 1 — Local Development
// Mode). A browser page cannot hand a real OS absolute path from a native file dialog to
// a Node backend (the File System Access API and <input webkitdirectory> both withhold
// real paths for sandboxing reasons) — that's a genuine platform constraint, not a
// design choice. The correct desktop-compatible answer, given analysis runs server-side
// via Node (real fs/git access), is a server-side directory browser: the frontend
// requests "list this path's subdirectories," the backend does real readdir/stat/git
// calls exactly like a Node CLI tool would. This only makes sense when the web server
// and the browser share a machine — i.e. exactly the self-hosted "Local Mode" scenario
// this feature is for.
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, dirname as pathDirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { RepositorySummary } from './types';

const WEB_ROOT = join(pathDirname(fileURLToPath(import.meta.url)), '..');

/** Same default as before REPO_ROOTS existed — the renderright monorepo's own parent
 * directory, so the picker has something real to show with zero required setup. */
export function getConfiguredRoots(): string[] {
  const configured = process.env.REPO_ROOTS;
  if (configured) {
    return configured.split(',').map((entry) => entry.trim()).filter(Boolean);
  }
  return [join(WEB_ROOT, '..', '..')];
}

export function isGitRepository(path: string): boolean {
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

export function describeRepository(path: string, name: string): RepositorySummary {
  const isFullAnalysis = hasKnownPlaygroundStructure(path);
  return {
    name,
    path,
    currentBranch: getCurrentBranch(path),
    capabilityTier: isFullAnalysis ? 'full-analysis' : 'visual-detection-only',
    suggestedLocalUrl: isFullAnalysis ? 'http://localhost:5173' : undefined,
  };
}

/** REPO_ROOTS' immediate git-repository children — the "quick picks" shown up front,
 * unchanged in spirit from v1. The folder browser (browseDirectory below) is what
 * replaces the old single-card, demo-only experience for finding anything else. */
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
      summaries.push(describeRepository(candidatePath, entry));
    }
  }

  return summaries;
}

export interface DirectoryEntry {
  name: string;
  path: string;
  isGitRepository: boolean;
  /** Present only when isGitRepository is true — enough for the browser UI to render
   * the same capability-tier badge the picker cards already use, without a second call. */
  repository?: RepositorySummary;
}

export interface DirectoryListing {
  path: string;
  parentPath: string | null;
  entries: DirectoryEntry[];
}

/** A sensible starting point when no path is given: the first configured root if it
 * exists, otherwise the current user's home directory — always somewhere real to browse
 * from, never an empty dead end. */
export function defaultBrowsePath(): string {
  const [firstRoot] = getConfiguredRoots();
  if (firstRoot && existsSync(firstRoot)) return firstRoot;
  return homedir();
}

/**
 * Lists one directory's immediate subdirectories (never files — this browser exists
 * only to pick a repository folder), each tagged with whether it's a real git
 * repository. Silently skips entries this process can't stat (permission-denied
 * system folders, junctions to nowhere) rather than failing the whole listing.
 */
export function browseDirectory(requestedPath?: string): DirectoryListing {
  const path = requestedPath && existsSync(requestedPath) ? requestedPath : defaultBrowsePath();

  const rawEntries = (() => {
    try {
      return readdirSync(path);
    } catch {
      return [];
    }
  })();

  const entries: DirectoryEntry[] = [];
  for (const name of rawEntries) {
    if (name.startsWith('.')) continue; // hide dotfolders (.git itself, editor state, etc.)
    const candidatePath = join(path, name);
    let isDirectory = false;
    try {
      isDirectory = statSync(candidatePath).isDirectory();
    } catch {
      continue;
    }
    if (!isDirectory) continue;

    const isRepo = isGitRepository(candidatePath);
    entries.push({
      name,
      path: candidatePath,
      isGitRepository: isRepo,
      repository: isRepo ? describeRepository(candidatePath, name) : undefined,
    });
  }
  entries.sort((a, b) => a.name.localeCompare(b.name));

  const parent = pathDirname(path);
  const atRoot = parent === path; // path.dirname('C:\\') === 'C:\\' on Windows; '/' on POSIX
  return { path, parentPath: atRoot ? null : parent, entries };
}
