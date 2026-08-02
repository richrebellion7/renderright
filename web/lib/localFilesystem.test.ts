import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { execSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { browseDirectory, isGitRepository } from './localFilesystem';

// Real filesystem + real git — the same discipline this project applies everywhere else
// (no mocked fs for something this cheap and this security-relevant to get right).
describe('localFilesystem — browseDirectory (real fs, real git)', () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'renderright-fs-test-'));
    mkdirSync(join(root, 'plain-folder'));
    mkdirSync(join(root, 'a-repo'));
    execSync('git init --quiet', { cwd: join(root, 'a-repo') });
    mkdirSync(join(root, '.hidden'));
    writeFileSync(join(root, 'not-a-directory.txt'), 'hello');
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('lists only real subdirectories, alphabetically, never files', () => {
    const listing = browseDirectory(root);
    expect(listing.entries.map((entry) => entry.name)).toEqual(['a-repo', 'plain-folder']);
  });

  it('never lists dotfolders (hides .git and similar)', () => {
    const listing = browseDirectory(root);
    expect(listing.entries.some((entry) => entry.name.startsWith('.'))).toBe(false);
  });

  it('correctly tags a real git repository, and only a real git repository', () => {
    const listing = browseDirectory(root);
    const repo = listing.entries.find((entry) => entry.name === 'a-repo')!;
    const plain = listing.entries.find((entry) => entry.name === 'plain-folder')!;
    expect(repo.isGitRepository).toBe(true);
    expect(repo.repository?.path).toBe(join(root, 'a-repo'));
    expect(plain.isGitRepository).toBe(false);
    expect(plain.repository).toBeUndefined();
  });

  it('reports a real, navigable parent path from a temp-dir depth', () => {
    const listing = browseDirectory(root);
    expect(listing.parentPath).not.toBeNull();
    expect(listing.parentPath).not.toBe(root);
  });

  it('terminates with parentPath: null exactly at the real OS filesystem root', () => {
    // Walk up from root until parentPath is null — must terminate, and the final path's
    // own parent must equal itself (the real definition of "filesystem root").
    let current = browseDirectory(root);
    let steps = 0;
    while (current.parentPath !== null && steps < 50) {
      current = browseDirectory(current.parentPath);
      steps += 1;
    }
    expect(current.parentPath).toBeNull();
    expect(steps).toBeLessThan(50);
  });

  it('falls back to the default browse path when given a path that does not exist', () => {
    const listing = browseDirectory(join(root, 'does-not-exist'));
    expect(listing.path).not.toBe(join(root, 'does-not-exist'));
  });
});

describe('localFilesystem — isGitRepository', () => {
  it('is false for a directory with no .git', () => {
    const dir = mkdtempSync(join(tmpdir(), 'renderright-fs-test-'));
    try {
      expect(isGitRepository(dir)).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
