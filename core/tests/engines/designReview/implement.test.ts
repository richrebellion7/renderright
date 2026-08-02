import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { DesignRecommendation } from '../../../src/engines/designReview/types.js';
import type { AiProvider } from '../../../src/engines/designReview/providers/types.js';
import type { RunCapture } from '../../../src/types/index.js';

const generatePatchContentMock = vi.fn();
const provisionEnvironmentMock = vi.fn();
const captureRoutesAndViewportsMock = vi.fn();

vi.mock('../../../src/engines/designReview/patchGeneration.js', () => ({
  generatePatchContent: generatePatchContentMock,
}));
vi.mock('../../../src/engines/verification/environment/provisionEnvironment.js', () => ({
  provisionEnvironment: provisionEnvironmentMock,
}));
vi.mock('../../../src/engines/screenshot/capture.js', () => ({
  captureRoutesAndViewports: captureRoutesAndViewportsMock,
}));

const { implementRecommendation } = await import('../../../src/engines/designReview/implement.js');

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');
const PRODUCT_CARD_PATH = join(REPO_ROOT, 'playground', 'src', 'components', 'ProductCard.tsx');
const productCardContent = readFileSync(PRODUCT_CARD_PATH, 'utf8');

function makeRecommendation(overrides: Partial<DesignRecommendation> = {}): DesignRecommendation {
  return {
    id: 'rec-1',
    category: 'spacing',
    title: 'Tighten card padding',
    description: 'The card padding is inconsistent with the rest of the grid.',
    reasoning: 'Padding of 1rem breaks the 1.5rem rhythm used elsewhere.',
    affectedComponent: 'ProductCard',
    severity: 'low',
    ...overrides,
  };
}

const baselineCaptures: RunCapture[] = [
  { route: '/', viewport: 'desktop', screenshotPath: 'core/screenshots/home-desktop.png', elements: [] },
  { route: '/', viewport: 'mobile', screenshotPath: 'core/screenshots/home-mobile.png', elements: [] },
];

/** implementRecommendation only ever forwards this to the (mocked) generatePatchContent
 * call — its own identity/model never matter to implement.ts's control flow, so a
 * minimal stand-in is enough. */
const fakeProvider: AiProvider = {
  id: 'gemini',
  model: 'test-model',
  generateText: vi.fn(),
};

beforeEach(() => {
  vi.clearAllMocks();
});

describe('implementRecommendation — locating the affected component (real AST source index)', () => {
  it('returns no-code-location when the recommendation names no affectedComponent', async () => {
    const outcome = await implementRecommendation(makeRecommendation({ affectedComponent: undefined }), baselineCaptures, fakeProvider);
    expect(outcome.kind).toBe('no-code-location');
  });

  it('returns no-code-location when affectedComponent does not match any real component', async () => {
    const outcome = await implementRecommendation(makeRecommendation({ affectedComponent: 'NoSuchComponent' }), baselineCaptures, fakeProvider);
    expect(outcome.kind).toBe('no-code-location');
  });
});

describe('implementRecommendation — patch generation', () => {
  it('returns patch-generation-failed when Claude\'s response has no parseable code block', async () => {
    generatePatchContentMock.mockResolvedValue(null);

    const outcome = await implementRecommendation(makeRecommendation(), baselineCaptures, fakeProvider);

    expect(outcome.kind).toBe('patch-generation-failed');
    expect(provisionEnvironmentMock).not.toHaveBeenCalled();
  });

  it('returns no-op when the proposed content is identical to the current file', async () => {
    generatePatchContentMock.mockResolvedValue(productCardContent);

    const outcome = await implementRecommendation(makeRecommendation(), baselineCaptures, fakeProvider);

    expect(outcome.kind).toBe('no-op');
    expect(provisionEnvironmentMock).not.toHaveBeenCalled();
  });
});

describe('implementRecommendation — review + provisioning (happy path and environment failure)', () => {
  const patchedContent = productCardContent.replace(
    'className="p-4"',
    'className="p-6"',
  );

  it('builds a structurally valid ai-generated patch that Reviewer approves, then reports environment-error when provisioning fails', async () => {
    generatePatchContentMock.mockResolvedValue(patchedContent);
    provisionEnvironmentMock.mockResolvedValue({
      kind: 'failed',
      classification: { classification: 'environment-failure', detail: 'simulated provisioning failure' },
      retriesAttempted: 2,
    });

    const outcome = await implementRecommendation(makeRecommendation(), baselineCaptures, fakeProvider);

    expect(outcome.kind).toBe('environment-error');
    if (outcome.kind !== 'environment-error') return;
    expect(outcome.patch.strategy).toBe('ai-generated');
    expect(outcome.patch.targetFile).toBe('playground/src/components/ProductCard.tsx');
    expect(outcome.review.approved).toBe(true);
    expect(outcome.detail).toContain('simulated provisioning failure');
  });

  it('returns implemented with real before/after screenshot paths when provisioning and capture succeed', async () => {
    generatePatchContentMock.mockResolvedValue(patchedContent);
    const cleanup = vi.fn().mockResolvedValue(undefined);
    provisionEnvironmentMock.mockResolvedValue({
      kind: 'ready',
      baseUrl: 'http://localhost:5999',
      cleanup,
    });
    captureRoutesAndViewportsMock.mockResolvedValue([
      { route: '/', viewport: 'desktop', screenshotPath: 'core/screenshots/home-desktop-port5999.png', elements: [] },
      { route: '/', viewport: 'mobile', screenshotPath: 'core/screenshots/home-mobile-port5999.png', elements: [] },
    ]);

    const outcome = await implementRecommendation(makeRecommendation(), baselineCaptures, fakeProvider);

    expect(outcome.kind).toBe('implemented');
    if (outcome.kind !== 'implemented') return;
    expect(outcome.beforeScreenshot).toBe('core/screenshots/home-desktop.png');
    expect(outcome.afterScreenshot).toBe('core/screenshots/home-desktop-port5999.png');
    expect(outcome.group.issueIds).toEqual([]);
    expect(outcome.group.observationSummary.affectedViewports).toEqual(['desktop']);
    expect(cleanup).toHaveBeenCalledOnce();
  });

  it('still tears down the environment when capture throws', async () => {
    generatePatchContentMock.mockResolvedValue(patchedContent);
    const cleanup = vi.fn().mockResolvedValue(undefined);
    provisionEnvironmentMock.mockResolvedValue({ kind: 'ready', baseUrl: 'http://localhost:5999', cleanup });
    captureRoutesAndViewportsMock.mockRejectedValue(new Error('capture failed'));

    await expect(implementRecommendation(makeRecommendation(), baselineCaptures, fakeProvider)).rejects.toThrow('capture failed');
    expect(cleanup).toHaveBeenCalledOnce();
  });
});
