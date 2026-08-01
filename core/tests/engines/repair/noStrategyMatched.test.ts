import { describe, expect, it } from 'vitest';
import { proposePatch } from '../../../src/engines/repair/index.js';
import { NoConfidentRepairError } from '../../../src/engines/repair/types.js';
import { makeCodeLocation, makeGroup, makeReference } from './testFixtures.js';

describe('proposePatch — no strategy matched (D2/D8)', () => {
  it('throws NoConfidentRepairError for a synthetic group of an unregistered structural shape, without crashing', async () => {
    const group = makeGroup({
      codeLocation: makeCodeLocation({
        componentName: 'SomeUnknownComponent',
        references: [
          makeReference({
            role: 'template',
            filePath: 'playground/src/components/SomeUnknownComponent.tsx',
            description: 'An unregistered kind of defect no strategy claims to fix.',
          }),
        ],
      }),
    });

    await expect(proposePatch(group)).rejects.toThrow(NoConfidentRepairError);
  });

  it('is a distinct, recognizable error type, not a generic unhandled exception', async () => {
    const group = makeGroup({
      codeLocation: makeCodeLocation({
        references: [makeReference({ role: 'template', filePath: 'playground/src/components/Nowhere.tsx' })],
      }),
    });

    let caught: unknown;
    try {
      await proposePatch(group);
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(NoConfidentRepairError);
    expect((caught as Error).name).toBe('NoConfidentRepairError');
    expect((caught as Error).message.length).toBeGreaterThan(0);
  });
});
