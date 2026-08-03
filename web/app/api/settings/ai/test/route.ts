import { NextResponse } from 'next/server';
import { testAiSettingsConnection } from '@/lib/aiSettings';
import type { AiProviderId } from '@/lib/types';

const VALID_PROVIDERS: readonly AiProviderId[] = ['gemini', 'anthropic', 'openai', 'openrouter'];

/** Tests the given (not-yet-necessarily-saved) provider/key with one real, minimal call
 * against the provider itself — the user sees a genuine pass/fail before committing to
 * Save, never a fabricated success. */
export async function POST(request: Request) {
  const body = (await request.json()) as { provider?: string; apiKey?: string; model?: string };

  if (!body.provider || !VALID_PROVIDERS.includes(body.provider as AiProviderId)) {
    return NextResponse.json({ error: 'A valid AI provider must be selected.' }, { status: 400 });
  }
  if (!body.apiKey || body.apiKey.trim().length === 0) {
    return NextResponse.json({ error: 'An API key is required.' }, { status: 400 });
  }

  const result = await testAiSettingsConnection({
    provider: body.provider as AiProviderId,
    apiKey: body.apiKey.trim(),
    model: body.model?.trim() || undefined,
  });
  return NextResponse.json(result);
}
