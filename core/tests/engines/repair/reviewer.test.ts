import { describe, expect, it } from 'vitest';
import { reviewPatch } from '../../../src/engines/repair/reviewer.js';
import { makeCodeLocation, makeGroup, makePatch, makeReference } from './testFixtures.js';

function makeValidGroup() {
  return makeGroup({
    codeLocation: makeCodeLocation({
      references: [makeReference({ filePath: 'playground/src/components/Widget.tsx', editTarget: true })],
    }),
  });
}

describe('reviewPatch — deterministic path aggregation (D2/D5)', () => {
  it('runs all 3 registered checks and approves when all pass', async () => {
    const result = await reviewPatch(makePatch(), makeValidGroup());

    expect(result.approved).toBe(true);
    expect(result.findings).toHaveLength(3);
    expect(result.findings.every((f) => f.passed)).toBe(true);
    expect(new Set(result.findings.map((f) => f.checkName)).size).toBe(3);
    expect(result.concerns).toEqual([]);
    expect(result.revisionInstruction).toBeUndefined();
  });

  it('rejects and derives concerns/revisionInstruction from failed findings when a check fails', async () => {
    const group = makeValidGroup();
    const badPatch = makePatch({ targetFile: 'playground/src/components/Wrong.tsx' });

    const result = await reviewPatch(badPatch, group);

    expect(result.approved).toBe(false);
    const failed = result.findings.filter((f) => !f.passed);
    expect(failed.length).toBeGreaterThan(0);
    expect(result.concerns).toEqual(failed.map((f) => f.detail));
    expect(result.revisionInstruction).toBe(failed[0].detail);
  });
});

describe('reviewPatch — ai-generated patches run the same generic checks (v1 productization)', () => {
  it('runs all 3 registered checks (no distinct AI-only path) and approves a structurally valid ai-generated patch', async () => {
    const result = await reviewPatch(makePatch({ strategy: 'ai-generated' }), makeValidGroup());

    expect(result.approved).toBe(true);
    expect(result.findings).toHaveLength(3);
    expect(result.findings.every((f) => f.passed)).toBe(true);
  });

  it('still rejects a structurally invalid ai-generated patch via the same checks a deterministic one would fail', async () => {
    const badPatch = makePatch({ strategy: 'ai-generated', targetFile: 'playground/src/components/Wrong.tsx' });

    const result = await reviewPatch(badPatch, makeValidGroup());

    expect(result.approved).toBe(false);
    const failed = result.findings.filter((f) => !f.passed);
    expect(failed.length).toBeGreaterThan(0);
  });
});

describe('reviewPatch — read-only, no mutation of inputs', () => {
  it('does not mutate its group or patch inputs', async () => {
    const group = makeValidGroup();
    const patch = makePatch();

    const groupBefore = JSON.parse(JSON.stringify(group));
    const patchBefore = JSON.parse(JSON.stringify(patch));

    await reviewPatch(patch, group);

    expect(group).toEqual(groupBefore);
    expect(patch).toEqual(patchBefore);
  });

  it('forceReject layers one real, labeled finding on top of genuine check results rather than bypassing them', async () => {
    const result = await reviewPatch(makePatch(), makeValidGroup(), { forceReject: true });

    expect(result.approved).toBe(false);
    expect(result.findings).toHaveLength(4); // 3 real checks (all passing) + 1 forced
    expect(result.findings.slice(0, 3).every((f) => f.passed)).toBe(true);
    expect(result.findings[3].checkName).toBe('test-only-forced-rejection');
    expect(result.findings[3].passed).toBe(false);
    expect(result.revisionInstruction).toBe(result.findings[3].detail);
  });
});
