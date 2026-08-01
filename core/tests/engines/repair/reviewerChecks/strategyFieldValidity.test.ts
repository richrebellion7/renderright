import { describe, expect, it } from 'vitest';
import { strategyFieldValidityCheck } from '../../../../src/engines/repair/reviewerChecks/strategyFieldValidity.js';
import { makeGroup, makePatch } from '../testFixtures.js';

describe('strategyFieldValidityCheck', () => {
  it('passes when a deterministic patch has confidence exactly 1.0', () => {
    const finding = strategyFieldValidityCheck.run(makeGroup(), makePatch({ strategy: 'deterministic', confidence: 1.0 }));

    expect(finding.checkName).toBe('strategyFieldValidity');
    expect(finding.passed).toBe(true);
  });

  it('fails when a deterministic patch has a confidence other than 1.0, naming the actual value found', () => {
    const finding = strategyFieldValidityCheck.run(makeGroup(), makePatch({ strategy: 'deterministic', confidence: 0.5 }));

    expect(finding.passed).toBe(false);
    expect(finding.detail).toContain('0.5');
  });

  it('does not apply the 1.0 requirement to an ai-generated patch', () => {
    const finding = strategyFieldValidityCheck.run(makeGroup(), makePatch({ strategy: 'ai-generated', confidence: 0.2 }));

    expect(finding.passed).toBe(true);
  });
});
