// The provider factory — the one place that dispatches on AiProviderId. Adding a future
// provider means one new file plus one new case here, nothing else in designReview/
// changes (Part 4 of the v2 handoff: "the architecture should make adding future
// providers straightforward").
import type { AiProvider, ProviderConfig } from './types.js';
import { createAnthropicProvider, testAnthropicConnection } from './anthropicProvider.js';
import { createGeminiProvider, testGeminiConnection } from './geminiProvider.js';
import { createOpenAiProvider, testOpenAiConnection } from './openaiProvider.js';
import { createOpenRouterProvider, testOpenRouterConnection } from './openrouterProvider.js';

export function createAiProvider(config: ProviderConfig): AiProvider {
  switch (config.provider) {
    case 'gemini':
      return createGeminiProvider(config.apiKey, config.model);
    case 'anthropic':
      return createAnthropicProvider(config.apiKey, config.model);
    case 'openai':
      return createOpenAiProvider(config.apiKey, config.model);
    case 'openrouter':
      return createOpenRouterProvider(config.apiKey, config.model);
  }
}

/**
 * A minimal, cheap real call against the provider itself — Settings' "Test Connection"
 * (Part 5). Resolves on success; throws the provider's own real rejection otherwise,
 * never a fabricated pass.
 */
export async function testProviderConnection(config: ProviderConfig): Promise<void> {
  switch (config.provider) {
    case 'gemini':
      return testGeminiConnection(config.apiKey, config.model);
    case 'anthropic':
      return testAnthropicConnection(config.apiKey, config.model);
    case 'openai':
      return testOpenAiConnection(config.apiKey, config.model);
    case 'openrouter':
      return testOpenRouterConnection(config.apiKey, config.model);
  }
}

export * from './types.js';
