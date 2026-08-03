import { describe, expect, it } from 'vitest';
import { createAiProvider } from '../../../../src/engines/designReview/providers/index.js';
import type { ProviderConfig } from '../../../../src/engines/designReview/providers/types.js';

// Constructing a provider never makes a network call (each SDK client is lazy) — these
// tests exercise the factory's dispatch and each provider's default-model resolution
// for real, without hitting any real API.
describe('createAiProvider — dispatch (D1: one new file + one new case per provider)', () => {
  it('dispatches gemini with its documented default model', () => {
    const provider = createAiProvider({ provider: 'gemini', apiKey: 'test-key' });
    expect(provider.id).toBe('gemini');
    expect(provider.model).toBe('gemini-2.5-flash');
  });

  it('dispatches anthropic with its documented default model', () => {
    const provider = createAiProvider({ provider: 'anthropic', apiKey: 'test-key' });
    expect(provider.id).toBe('anthropic');
    expect(provider.model).toBe('claude-sonnet-5');
  });

  it('dispatches openai with its documented default model', () => {
    const provider = createAiProvider({ provider: 'openai', apiKey: 'test-key' });
    expect(provider.id).toBe('openai');
    expect(provider.model).toBe('gpt-4.1-mini');
  });

  it('dispatches openrouter with its documented default model', () => {
    const provider = createAiProvider({ provider: 'openrouter', apiKey: 'test-key' });
    expect(provider.id).toBe('openrouter');
    expect(provider.model).toBe('openai/gpt-4o-mini');
  });

  it('honors an explicit model override', () => {
    const config: ProviderConfig = { provider: 'gemini', apiKey: 'test-key', model: 'gemini-custom' };
    expect(createAiProvider(config).model).toBe('gemini-custom');
  });
});
