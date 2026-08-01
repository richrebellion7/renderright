// Reads a target file's current live content at repair time, given a repo-relative
// path from an editTarget reference (D6). Repair never has file content pre-loaded
// into it via IssueGroup/CodeLocation — it reads live, at the moment it generates a
// patch, so the patch is always computed against the file's actual current state.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');

/** Resolves a repo-relative path (e.g. "playground/src/data/products.ts") to an absolute one. */
export function toAbsolutePath(repoRelativePath: string): string {
  return join(REPO_ROOT, ...repoRelativePath.split('/'));
}

/** Reads a repo-relative file's current live content as UTF-8 text. */
export function readRepoFile(repoRelativePath: string): string {
  return readFileSync(toAbsolutePath(repoRelativePath), 'utf8');
}

/** Whether a repo-relative path currently exists on disk. */
export function repoFileExists(repoRelativePath: string): boolean {
  return existsSync(toAbsolutePath(repoRelativePath));
}
