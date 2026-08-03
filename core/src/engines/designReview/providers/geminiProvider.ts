// Google Gemini provider — the recommended default (Part 4 of the v2 handoff): Gemini's
// free tier is generous enough for demonstrations, so it's the path a first-time user
// hits with the least friction.
import { GoogleGenerativeAI } from '@google/generative-ai';
import type { AiGenerateParams, AiProvider } from './types.js';

const DEFAULT_MODEL = 'gemini-2.5-flash';

export function createGeminiProvider(apiKey: string, model?: string): AiProvider {
  const resolvedModel = model || DEFAULT_MODEL;
  const client = new GoogleGenerativeAI(apiKey);
  const generativeModel = client.getGenerativeModel({ model: resolvedModel });

  return {
    id: 'gemini',
    model: resolvedModel,
    async generateText(params: AiGenerateParams, onTextDelta?: (delta: string) => void): Promise<string> {
      const imageParts = params.images.map((image) => ({
        inlineData: { mimeType: image.mediaType, data: image.base64Data },
      }));

      const result = await generativeModel.generateContentStream({
        contents: [{ role: 'user', parts: [...imageParts, { text: params.prompt }] }],
        generationConfig: { maxOutputTokens: params.maxTokens },
      });

      let accumulatedText = '';
      for await (const chunk of result.stream) {
        const delta = chunk.text();
        if (delta) {
          accumulatedText += delta;
          onTextDelta?.(delta);
        }
      }
      return accumulatedText;
    },
  };
}

export async function testGeminiConnection(apiKey: string, model?: string): Promise<void> {
  const client = new GoogleGenerativeAI(apiKey);
  const generativeModel = client.getGenerativeModel({ model: model || DEFAULT_MODEL });
  await generativeModel.generateContent('ping');
}
