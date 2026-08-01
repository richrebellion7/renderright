import { describe, expect, it } from 'vitest';
import { proposePatch } from '../../../src/engines/repair/index.js';
import { NoConfidentRepairError } from '../../../src/engines/repair/types.js';
import { makeCodeLocation, makeGroup, makeReference } from './testFixtures.js';

const FEATURE_BADGES_FILE = 'playground/src/components/FeatureBadges.tsx';

function makeHorizontalOverflowGroup() {
  return makeGroup({
    id: 'group-featurebadges-6-15',
    codeLocation: makeCodeLocation({
      componentName: 'FeatureBadges',
      references: [
        makeReference({
          role: 'template',
          filePath: FEATURE_BADGES_FILE,
          lineRange: [6, 15],
          description: 'The container <div> in FeatureBadges.tsx wrapping the 4 badge <span> elements.',
          matchedClassNames: ['flex', 'gap-2', 'px-4', 'py-2'],
        }),
      ],
    }),
  });
}

describe('proposePatch — retry-avoidance (D9)', () => {
  it('produces a real deterministic patch on the first attempt (no attemptContext)', async () => {
    const patch = await proposePatch(makeHorizontalOverflowGroup());

    expect(patch.strategy).toBe('deterministic');
    expect(patch.confidence).toBe(1.0);
    expect(patch.diff.length).toBeGreaterThan(0);
  });

  it('does not repeat the identical patch on retry — produces the D8 outcome instead, since this milestone registers exactly one strategy per defect type', async () => {
    const group = makeHorizontalOverflowGroup();
    const firstPatch = await proposePatch(group);

    await expect(
      proposePatch(group, {
        attemptNumber: 2,
        previousStrategyId: 'horizontal-overflow',
        previousPatchDiff: firstPatch.diff,
        failureReason: 'review-rejected',
        reviewConcerns: ['test-only rejection'],
      }),
    ).rejects.toThrow(NoConfidentRepairError);
  });

  it('also refuses on a retry after a verification failure, not just a review rejection', async () => {
    const group = makeHorizontalOverflowGroup();
    await proposePatch(group);

    await expect(
      proposePatch(group, {
        attemptNumber: 2,
        previousStrategyId: 'horizontal-overflow',
        failureReason: 'verification-failed',
        verificationExplanation: 'test-only verification failure',
      }),
    ).rejects.toThrow(NoConfidentRepairError);
  });

  it('excludes by the specific previousStrategyId, not blanket-disabling retries for the group', async () => {
    const group = makeHorizontalOverflowGroup();

    // A retry that names a DIFFERENT defect type's strategy as "already tried" should
    // not block the real, still-untried match for this group.
    const patch = await proposePatch(group, {
      attemptNumber: 2,
      previousStrategyId: 'missing-image',
      failureReason: 'verification-failed',
      verificationExplanation: 'unrelated failure',
    });

    expect(patch.strategy).toBe('deterministic');
  });
});
