import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { execSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isGitRepository, validateProjectFolder } from './localFilesystem';

// Real filesystem + real git — the same discipline this project applies everywhere else
// (no mocked fs for something this cheap and this security-relevant to get right).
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

describe('localFilesystem — validateProjectFolder (real fs, real git)', () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'renderright-validate-test-'));
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('fails with not-found for a path that does not exist', () => {
    const result = validateProjectFolder(join(root, 'nowhere'));
    expect(result.ok).toBe(false);
    expect(!result.ok && result.reason).toBe('not-found');
  });

  it('fails with not-frontend for a git repo with no package.json', () => {
    const dir = join(root, 'no-package-json');
    mkdirSync(dir);
    execSync('git init --quiet', { cwd: dir });
    const result = validateProjectFolder(dir);
    expect(result.ok).toBe(false);
    expect(!result.ok && result.reason).toBe('not-frontend');
  });

  it('fails with not-frontend for a non-git folder with no package.json either', () => {
    const dir = join(root, 'plain-empty-folder');
    mkdirSync(dir);
    const result = validateProjectFolder(dir);
    expect(result.ok).toBe(false);
    expect(!result.ok && result.reason).toBe('not-frontend');
  });

  it('succeeds for a folder with package.json but no .git — not a hard failure, just advisory', () => {
    const dir = join(root, 'no-git-but-frontend');
    mkdirSync(dir);
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ dependencies: { react: '^19.0.0' } }));
    const result = validateProjectFolder(dir);
    expect(result.ok).toBe(true);
    expect(result.ok && result.repository.isGitRepository).toBe(false);
    expect(result.ok && result.repository.currentBranch).toBeNull();
  });

  it('succeeds and detects a framework for a real git repo with a recognizable package.json', () => {
    const dir = join(root, 'my-next-app');
    mkdirSync(dir);
    execSync('git init --quiet', { cwd: dir });
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ dependencies: { next: '^15.0.0', react: '^19.0.0' } }));
    const result = validateProjectFolder(dir);
    expect(result.ok).toBe(true);
    expect(result.ok && result.repository.framework).toBe('Next.js');
    expect(result.ok && result.repository.name).toBe('my-next-app');
    expect(result.ok && result.repository.isGitRepository).toBe(true);
    expect(result.ok && typeof result.repository.currentBranch).toBe('string');
  });

  it('succeeds with an undefined framework when package.json matches no known signal', () => {
    const dir = join(root, 'unrecognized-stack');
    mkdirSync(dir);
    execSync('git init --quiet', { cwd: dir });
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ dependencies: { lodash: '^4.0.0' } }));
    const result = validateProjectFolder(dir);
    expect(result.ok).toBe(true);
    expect(result.ok && result.repository.framework).toBeUndefined();
  });
});
