// Shared implementation for both OpenAI and OpenRouter — OpenRouter deliberately
// exposes an OpenAI-compatible Chat Completions API, so one real implementation covers
// both; only the base URL, default model, and provider id differ.
import OpenAI from 'openai';
import type { AiGenerateParams, AiProvider, AiProviderId } from './types.js';

interface OpenAiCompatibleOptions {
  readonly id: Extract<AiProviderId, 'openai' | 'openrouter'>;
  readonly baseURL?: string;
  readonly defaultModel: string;
}

function buildClient(apiKey: string, baseURL?: string): OpenAI {
  return new OpenAI({ apiKey, baseURL });
}

function toContentParts(params: AiGenerateParams): OpenAI.Chat.Completions.ChatCompletionContentPart[] {
  return [
    { type: 'text', text: params.prompt },
    ...params.images.map(
      (image): OpenAI.Chat.Completions.ChatCompletionContentPart => ({
        type: 'image_url',
        image_url: { url: `data:${image.mediaType};base64,${image.base64Data}` },
      }),
    ),
  ];
}

export function createOpenAiCompatibleProvider(apiKey: string, options: OpenAiCompatibleOptions, model?: string): AiProvider {
  const resolvedModel = model || options.defaultModel;
  const client = buildClient(apiKey, options.baseURL);

  return {
    id: options.id,
    model: resolvedModel,
    async generateText(params: AiGenerateParams, onTextDelta?: (delta: string) => void): Promise<string> {
      const stream = await client.chat.completions.create({
        model: resolvedModel,
        max_tokens: params.maxTokens,
        stream: true,
        messages: [{ role: 'user', content: toContentParts(params) }],
      });

      let accumulatedText = '';
      for await (const chunk of stream) {
        const delta = chunk.choices[0]?.delta?.content ?? '';
        if (delta) {
          accumulatedText += delta;
          onTextDelta?.(delta);
        }
      }
      return accumulatedText;
    },
  };
}

export async function testOpenAiCompatibleConnection(
  apiKey: string,
  options: OpenAiCompatibleOptions,
  model?: string,
): Promise<void> {
  const client = buildClient(apiKey, options.baseURL);
  await client.chat.completions.create({
    model: model || options.defaultModel,
    max_tokens: 1,
    messages: [{ role: 'user', content: 'ping' }],
  });
}
