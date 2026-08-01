import { describe, expect, it } from 'vitest';
import { metadataPlausibilityCheck } from '../../../../src/engines/repair/reviewerChecks/metadataPlausibility.js';
import { makeCodeLocation, makeGroup, makePatch, makeReference } from '../testFixtures.js';

describe('metadataPlausibilityCheck', () => {
  it('passes when targetFile matches the group\'s primary editTarget reference file', () => {
    const group = makeGroup({
      codeLocation: makeCodeLocation({
        references: [makeReference({ filePath: 'playground/src/components/Widget.tsx', editTarget: true })],
      }),
    });

    const finding = metadataPlausibilityCheck.run(group, makePatch({ targetFile: 'playground/src/components/Widget.tsx' }));

    expect(finding.checkName).toBe('metadataPlausibility');
    expect(finding.passed).toBe(true);
  });

  it('fails when targetFile diverges from the editTarget reference file, naming both', () => {
    const group = makeGroup({
      id: 'group-y',
      codeLocation: makeCodeLocation({
        references: [makeReference({ filePath: 'playground/src/components/Widget.tsx', editTarget: true })],
      }),
    });

    const finding = metadataPlausibilityCheck.run(
      group,
      makePatch({ targetFile: 'playground/src/components/Wrong.tsx' }),
    );

    expect(finding.passed).toBe(false);
    expect(finding.detail).toContain('Wrong.tsx');
    expect(finding.detail).toContain('Widget.tsx');
  });

  it('fails cleanly (not a crash) when the group has no reference marked editTarget at all', () => {
    const group = makeGroup({
      codeLocation: makeCodeLocation({
        references: [makeReference({ groupingKey: true, editTarget: false })],
      }),
    });

    const finding = metadataPlausibilityCheck.run(group, makePatch());

    expect(finding.passed).toBe(false);
    expect(finding.detail.length).toBeGreaterThan(0);
  });
});
