import type { AiProvider } from './types.js';
import { createOpenAiCompatibleProvider, testOpenAiCompatibleConnection } from './openaiCompatibleProvider.js';

const BASE_URL = 'https://openrouter.ai/api/v1';
const DEFAULT_MODEL = 'openai/gpt-4o-mini';

export function createOpenRouterProvider(apiKey: string, model?: string): AiProvider {
  return createOpenAiCompatibleProvider(apiKey, { id: 'openrouter', baseURL: BASE_URL, defaultModel: DEFAULT_MODEL }, model);
}

export async function testOpenRouterConnection(apiKey: string, model?: string): Promise<void> {
  await testOpenAiCompatibleConnection(apiKey, { id: 'openrouter', baseURL: BASE_URL, defaultModel: DEFAULT_MODEL }, model);
}
