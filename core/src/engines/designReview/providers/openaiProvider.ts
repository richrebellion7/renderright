import type { AiProvider } from './types.js';
import { createOpenAiCompatibleProvider, testOpenAiCompatibleConnection } from './openaiCompatibleProvider.js';

const DEFAULT_MODEL = 'gpt-4.1-mini';

export function createOpenAiProvider(apiKey: string, model?: string): AiProvider {
  return createOpenAiCompatibleProvider(apiKey, { id: 'openai', defaultModel: DEFAULT_MODEL }, model);
}

export async function testOpenAiConnection(apiKey: string, model?: string): Promise<void> {
  await testOpenAiCompatibleConnection(apiKey, { id: 'openai', defaultModel: DEFAULT_MODEL }, model);
}
