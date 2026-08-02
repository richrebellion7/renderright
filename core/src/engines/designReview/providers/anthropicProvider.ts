// Anthropic Claude provider — the original (v1) implementation, now behind the generic
// AiProvider interface instead of being called directly.
import Anthropic from '@anthropic-ai/sdk';
import type { AiGenerateParams, AiProvider } from './types.js';

const DEFAULT_MODEL = 'claude-sonnet-5';

export function createAnthropicProvider(apiKey: string, model?: string): AiProvider {
  const client = new Anthropic({ apiKey });
  const resolvedModel = model || DEFAULT_MODEL;

  return {
    id: 'anthropic',
    model: resolvedModel,
    async generateText(params: AiGenerateParams, onTextDelta?: (delta: string) => void): Promise<string> {
      const imageBlocks = params.images.map((image) => ({
        type: 'image' as const,
        source: { type: 'base64' as const, media_type: image.mediaType, data: image.base64Data },
      }));

      let accumulatedText = '';
      const stream = client.messages.stream({
        model: resolvedModel,
        max_tokens: params.maxTokens,
        messages: [{ role: 'user', content: [...imageBlocks, { type: 'text', text: params.prompt }] }],
      });

      stream.on('text', (delta) => {
        accumulatedText += delta;
        onTextDelta?.(delta);
      });

      await stream.finalMessage();
      return accumulatedText;
    },
  };
}

/** A minimal, cheap real call used only to confirm a key is valid (Settings' "Test Connection"). */
export async function testAnthropicConnection(apiKey: string, model?: string): Promise<void> {
  const client = new Anthropic({ apiKey });
  await client.messages.create({
    model: model || DEFAULT_MODEL,
    max_tokens: 1,
    messages: [{ role: 'user', content: 'ping' }],
  });
}
