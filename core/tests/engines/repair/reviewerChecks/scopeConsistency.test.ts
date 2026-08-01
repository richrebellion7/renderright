import { describe, expect, it } from 'vitest';
import { scopeConsistencyCheck } from '../../../../src/engines/repair/reviewerChecks/scopeConsistency.js';
import { makeCodeLocation, makeGroup, makePatch, makeReference } from '../testFixtures.js';

describe('scopeConsistencyCheck', () => {
  it('passes when the diff modifies exactly the group\'s declared editTarget file', () => {
    const group = makeGroup({
      codeLocation: makeCodeLocation({
        references: [makeReference({ filePath: 'playground/src/components/Widget.tsx', editTarget: true })],
      }),
    });

    const finding = scopeConsistencyCheck.run(group, makePatch());

    expect(finding.checkName).toBe('scopeConsistency');
    expect(finding.passed).toBe(true);
  });

  it('fails when the diff modifies a file outside the group\'s editTarget set, naming the offending file', () => {
    const group = makeGroup({
      id: 'group-x',
      codeLocation: makeCodeLocation({
        references: [makeReference({ filePath: 'playground/src/components/Widget.tsx', editTarget: true })],
      }),
    });
    const patch = makePatch({
      diff:
        '--- a/playground/src/components/Other.tsx\n' +
        '+++ b/playground/src/components/Other.tsx\n' +
        '@@ -1,1 +1,1 @@\n-old\n+new\n',
    });

    const finding = scopeConsistencyCheck.run(group, patch);

    expect(finding.passed).toBe(false);
    expect(finding.detail).toContain('playground/src/components/Other.tsx');
    expect(finding.detail).toContain('group-x');
  });

  it('permits a created (new) file even though it is not a declared editTarget', () => {
    const group = makeGroup({
      codeLocation: makeCodeLocation({
        references: [makeReference({ filePath: 'playground/src/data/products.ts', editTarget: true })],
      }),
    });
    // Mirrors the real missing-image shape: a modified declared file plus a created,
    // never-declared asset file, in one combined diff.
    const patch = makePatch({
      diff:
        '--- a/playground/src/data/products.ts\n+++ b/playground/src/data/products.ts\n@@ -1,1 +1,1 @@\n-old\n+new\n' +
        '--- /dev/null\n+++ b/playground/public/images/new-asset.svg\n@@ -0,0 +1,1 @@\n+<svg></svg>\n',
    });

    const finding = scopeConsistencyCheck.run(group, patch);

    expect(finding.passed).toBe(true);
  });

  it('still fails a multi-file diff if any MODIFIED (not created) file is out of scope', () => {
    const group = makeGroup({
      codeLocation: makeCodeLocation({
        references: [makeReference({ filePath: 'playground/src/data/products.ts', editTarget: true })],
      }),
    });
    const patch = makePatch({
      diff:
        '--- a/playground/src/data/products.ts\n+++ b/playground/src/data/products.ts\n@@ -1,1 +1,1 @@\n-old\n+new\n' +
        '--- a/playground/src/components/Sneaky.tsx\n+++ b/playground/src/components/Sneaky.tsx\n@@ -1,1 +1,1 @@\n-old\n+new\n',
    });

    const finding = scopeConsistencyCheck.run(group, patch);

    expect(finding.passed).toBe(false);
    expect(finding.detail).toContain('Sneaky.tsx');
  });

  it('only checks against references marked editTarget, ignoring groupingKey-only references', () => {
    const group = makeGroup({
      codeLocation: makeCodeLocation({
        references: [
          makeReference({
            role: 'template',
            filePath: 'playground/src/components/ProductCard.tsx',
            groupingKey: true,
            editTarget: false,
          }),
          makeReference({
            role: 'data',
            filePath: 'playground/src/data/products.ts',
            groupingKey: false,
            editTarget: true,
          }),
        ],
      }),
    });
    const patch = makePatch({
      diff:
        '--- a/playground/src/data/products.ts\n+++ b/playground/src/data/products.ts\n@@ -1,1 +1,1 @@\n-old\n+new\n',
    });

    expect(scopeConsistencyCheck.run(group, patch).passed).toBe(true);

    // Modifying the groupingKey-only (non-editTarget) file should NOT be permitted.
    const wrongPatch = makePatch({
      diff:
        '--- a/playground/src/components/ProductCard.tsx\n+++ b/playground/src/components/ProductCard.tsx\n@@ -1,1 +1,1 @@\n-old\n+new\n',
    });
    expect(scopeConsistencyCheck.run(group, wrongPatch).passed).toBe(false);
  });
});
