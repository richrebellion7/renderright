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
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join, dirname as pathDirname } from 'node:path';
import type { ProjectValidationResult, RepositorySummary } from './types';

/** A sensible starting point when no path is given: the first configured root if it
 * exists, otherwise the monorepo root (one level above the web workspace's own cwd,
 * which is reliably where `npm run dev|start --workspace=web` runs from both in local
 * dev and inside the container — unlike a path derived from import.meta.url, this
 * doesn't shift when Next.js bundles/relocates the compiled module), otherwise the
 * current user's home directory. Never the filesystem root — a bare "/" is a confusing,
 * unsafe-feeling starting point for a project picker. */
export function getConfiguredRoots(): string[] {
  const configured = process.env.REPO_ROOTS;
  if (configured) {
    return configured.split(',').map((entry) => entry.trim()).filter(Boolean);
  }
  return [join(process.cwd(), '..')];
}

export function defaultBrowsePath(): string {
  const [firstRoot] = getConfiguredRoots();
  if (firstRoot && existsSync(firstRoot)) return firstRoot;
  return homedir();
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

/** Ordered by specificity — a meta-framework's own package (next, nuxt, @sveltejs/kit,
 * @angular/core) is checked before its underlying library, so e.g. a Next.js project
 * reports "Next.js" rather than the less useful "React". Detection is best-effort
 * labeling only, never a validation gate — see validateProjectFolder's own comment for
 * why an unrecognized stack still isn't a failure. */
const FRAMEWORK_SIGNALS: ReadonlyArray<{ label: string; test: (deps: Record<string, unknown>) => boolean }> = [
  { label: 'Next.js', test: (d) => 'next' in d },
  { label: 'Nuxt', test: (d) => 'nuxt' in d || 'nuxt3' in d },
  { label: 'SvelteKit', test: (d) => '@sveltejs/kit' in d },
  { label: 'Svelte', test: (d) => 'svelte' in d },
  { label: 'Angular', test: (d) => '@angular/core' in d },
  { label: 'Remix', test: (d) => '@remix-run/react' in d },
  { label: 'Vue', test: (d) => 'vue' in d },
  { label: 'Astro', test: (d) => 'astro' in d },
  { label: 'React (Vite)', test: (d) => 'vite' in d && 'react' in d },
  { label: 'React', test: (d) => 'react' in d },
  { label: 'Vite', test: (d) => 'vite' in d },
];

function detectFramework(repositoryPath: string): string | undefined {
  try {
    const pkg = JSON.parse(readFileSync(join(repositoryPath, 'package.json'), 'utf-8'));
    const deps: Record<string, unknown> = { ...pkg.dependencies, ...pkg.devDependencies };
    return FRAMEWORK_SIGNALS.find((signal) => signal.test(deps))?.label;
  } catch {
    return undefined;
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
    framework: detectFramework(path),
  };
}

/**
 * The gate the project picker (Part 1, v4 handoff) runs once, when the user confirms a
 * folder — not while merely browsing. Every failure returns a plain-language reason a
 * non-technical user can act on, per the requirement that an invalid folder shows a
 * friendly explanation instead of silently allowing analysis to start against it.
 */
export function validateProjectFolder(path: string): ProjectValidationResult {
  if (!existsSync(path) || !statSync(path).isDirectory()) {
    return {
      ok: false,
      reason: 'not-found',
      message: "This folder doesn't exist anymore. It may have been moved, renamed, or deleted — choose another folder.",
    };
  }
  if (!isGitRepository(path)) {
    return {
      ok: false,
      reason: 'not-git',
      message:
        "This folder isn't a Git repository. RenderRight needs Git history to create branches and pull requests for fixes — run \"git init\" in this folder, or choose a different one.",
    };
  }
  if (!existsSync(join(path, 'package.json'))) {
    return {
      ok: false,
      reason: 'not-frontend',
      message:
        "No package.json was found in this folder. RenderRight analyzes frontend projects built with npm, yarn, or pnpm — choose the folder that contains your project's package.json.",
    };
  }
  return { ok: true, repository: describeRepository(path, basename(path)) };
}

export interface DirectoryEntry {
  name: string;
  path: string;
  /** A light hint shown while browsing, not a selection shortcut — the user still
   * explicitly confirms a folder via "Select This Folder"; validation runs then. */
  isGitRepository: boolean;
}

export interface DirectoryListing {
  path: string;
  parentPath: string | null;
  entries: DirectoryEntry[];
}

/**
 * Lists one directory's immediate subdirectories (never files — this browser exists
 * only to pick a project folder). Silently skips entries this process can't stat
 * (permission-denied system folders, junctions to nowhere) rather than failing the whole
 * listing.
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

    entries.push({ name, path: candidatePath, isGitRepository: isGitRepository(candidatePath) });
  }
  entries.sort((a, b) => a.name.localeCompare(b.name));

  const parent = pathDirname(path);
  const atRoot = parent === path; // path.dirname('C:\\') === 'C:\\' on Windows; '/' on POSIX
  return { path, parentPath: atRoot ? null : parent, entries };
}
