// Local project validation (v5 productization, Part 1 — Local Development Mode). The
// server never presents an in-app directory browser anymore: the user picks a folder via
// a real native OS dialog (see nativeFolderPicker.ts), and this module's only job is to
// take the real absolute path that comes back and decide whether it's a valid, analyzable
// project — plus derive the display metadata (branch, framework, capability tier) for the
// repository card.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import type { ProjectValidationResult, RepositorySummary } from './types';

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
  const isGit = isGitRepository(path);
  const isFullAnalysis = hasKnownPlaygroundStructure(path);
  return {
    name,
    path,
    isGitRepository: isGit,
    currentBranch: isGit ? getCurrentBranch(path) : null,
    capabilityTier: isFullAnalysis ? 'full-analysis' : 'visual-detection-only',
    suggestedLocalUrl: isFullAnalysis ? 'http://localhost:5173' : undefined,
    framework: detectFramework(path),
  };
}

/**
 * The gate run once the native OS folder dialog returns a real absolute path (Part 1, v5
 * handoff). Only two things actually block selection: the folder not existing, and no
 * package.json (nothing for RenderRight's npm/frontend pipeline to run). Not being a git
 * repository is deliberately NOT a hard failure — RepositorySummary.isGitRepository
 * surfaces it instead, as an advisory ("PR creation will be unavailable") rather than a
 * rejection, since detection/verification still work perfectly well without git.
 */
export function validateProjectFolder(path: string): ProjectValidationResult {
  if (!existsSync(path) || !statSync(path).isDirectory()) {
    return {
      ok: false,
      reason: 'not-found',
      message: "This folder doesn't exist anymore. It may have been moved, renamed, or deleted — choose another folder.",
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
