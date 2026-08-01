import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { captureBaseline } from '../src/engines/screenshot/index.js';
import { detectIssues } from '../src/engines/detection/index.js';
import { locateAll } from '../src/engines/codeIntelligence/index.js';
import { planRepairs } from '../src/engines/detection/planner.js';
import { proposePatch } from '../src/engines/repair/index.js';
import type { IssueGroup, ProposedPatch } from '../src/types/index.js';

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

let groups: IssueGroup[];
let patchesByGroupId: Map<string, ProposedPatch>;

beforeAll(async () => {
  const captures = await captureBaseline();
  const issues = await detectIssues(captures);
  const locationResults = await locateAll(issues, captures);
  const resolved = locationResults.filter((result) => result.status === 'resolved');
  const plan = await planRepairs(issues, resolved);
  groups = plan.groups;

  patchesByGroupId = new Map();
  for (const group of groups) {
    patchesByGroupId.set(group.id, await proposePatch(group));
  }
}, 60_000);

function writePatchFile(diff: string): string {
  const dir = mkdtempSync(join(tmpdir(), 'renderright-patch-'));
  const path = join(dir, 'patch.diff');
  writeFileSync(path, diff, 'utf8');
  return path;
}

describe('Repair engine — real integration against the live Playground (Milestone 7)', () => {
  it('produces exactly 3 real ProposedPatch objects, each deterministic at confidence 1.0', () => {
    expect(groups).toHaveLength(3);
    expect(patchesByGroupId.size).toBe(3);

    for (const patch of patchesByGroupId.values()) {
      expect(patch.strategy).toBe('deterministic');
      expect(patch.confidence).toBe(1.0);
      expect(patch.diff.length).toBeGreaterThan(0);
      expect(patch.rootCauseFlag).toBe(true);
    }
  });

  it('every generated diff applies cleanly via real `git apply --check` against a clean checkout', () => {
    for (const [groupId, patch] of patchesByGroupId) {
      const patchFile = writePatchFile(patch.diff);
      expect(
        () => execFileSync('git', ['apply', '--check', patchFile], { cwd: REPO_ROOT, stdio: 'pipe' }),
        `patch for ${groupId} should apply cleanly`,
      ).not.toThrow();
    }
  });

  it('the text-overflow diff touches exactly ProductCard.tsx and adds truncate to the <h3>', () => {
    const group = groups.find((g) => g.codeLocation.references.some((r) => r.description.includes('<h3>')));
    expect(group).toBeDefined();
    const patch = patchesByGroupId.get(group!.id)!;

    expect(patch.targetFile).toBe('playground/src/components/ProductCard.tsx');
    expect(patch.diff).toContain('truncate');
    expect(patch.diff).not.toContain('/dev/null'); // single-file modification, not a new file
  });

  it('the horizontal-overflow diff touches exactly FeatureBadges.tsx and adds flex-wrap', () => {
    const group = groups.find((g) => g.codeLocation.componentName === 'FeatureBadges');
    expect(group).toBeDefined();
    const patch = patchesByGroupId.get(group!.id)!;

    expect(patch.targetFile).toBe('playground/src/components/FeatureBadges.tsx');
    expect(patch.diff).toContain('flex-wrap');
    expect(patch.diff).not.toContain('/dev/null');
  });

  describe('the missing-image patch, applied for real to an isolated git worktree', () => {
    let worktreeDir: string;

    beforeAll(() => {
      const group = groups.find((g) =>
        g.codeLocation.references.some((r) => r.role === 'data' && r.editTarget),
      );
      expect(group).toBeDefined();
      const patch = patchesByGroupId.get(group!.id)!;

      // Spans both products.ts's correction and the new asset file's creation, as one
      // multi-file unified diff (D4) — targetFile still reports products.ts as the
      // primary logical fix location.
      expect(patch.targetFile).toBe('playground/src/data/products.ts');
      expect(patch.diff).toContain('--- a/playground/src/data/products.ts');
      expect(patch.diff).toContain('--- /dev/null');
      expect(patch.diff).toContain('+++ b/playground/public/images/desk-lamp.svg');

      // Applied here, to a disposable git worktree — never to the real working tree.
      // playground/ is never touched as a source file by this implementation itself;
      // this is the "actual repair run" producing a run artifact, same category as
      // Screenshot Engine's captured screenshots.
      worktreeDir = mkdtempSync(join(tmpdir(), 'renderright-repair-worktree-'));
      execFileSync('git', ['worktree', 'add', '--detach', '--force', worktreeDir, 'HEAD'], {
        cwd: REPO_ROOT,
        stdio: 'pipe',
      });
      const patchFile = writePatchFile(patch.diff);
      execFileSync('git', ['apply', patchFile], { cwd: worktreeDir, stdio: 'pipe' });
    }, 30_000);

    afterAll(() => {
      if (worktreeDir) {
        try {
          execFileSync('git', ['worktree', 'remove', '--force', worktreeDir], { cwd: REPO_ROOT, stdio: 'pipe' });
        } catch {
          rmSync(worktreeDir, { recursive: true, force: true });
        }
      }
    });

    it('corrects products.ts to point at the new asset', () => {
      const productsContent = readFileSync(join(worktreeDir, 'playground/src/data/products.ts'), 'utf8');
      expect(productsContent).toContain("imageUrl: '/images/desk-lamp.svg'");
      expect(productsContent).not.toContain('desk-lamp-walnut.svg');
    });

    it('creates a well-formed, loadable SVG asset at the corrected path', () => {
      const svgContent = readFileSync(join(worktreeDir, 'playground/public/images/desk-lamp.svg'), 'utf8');

      expect(svgContent).toContain('<svg');
      expect(svgContent).toContain('width="400"');
      expect(svgContent).toContain('height="300"');
      expect(svgContent).toContain('</svg>');
      expect(svgContent).toContain('Minimalist Desk Lamp');

      // Well-formed enough for a browser to parse and render: balanced tags, valid xmlns.
      expect(svgContent).toContain('xmlns="http://www.w3.org/2000/svg"');
      expect((svgContent.match(/<svg/g) ?? []).length).toBe(1);
      expect((svgContent.match(/<\/svg>/g) ?? []).length).toBe(1);
    });
  });
});
