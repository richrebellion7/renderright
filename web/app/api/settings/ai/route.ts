import { NextResponse } from 'next/server';
import { getAiSettingsStatus, saveAiSettings, clearAiSettings } from '@/lib/aiSettings';
import type { AiProviderId } from '@/lib/types';

const VALID_PROVIDERS: readonly AiProviderId[] = ['gemini', 'anthropic', 'openai', 'openrouter'];

/** Never returns the real API key — see AiSettingsStatus. */
export async function GET() {
  return NextResponse.json(getAiSettingsStatus());
}

export async function POST(request: Request) {
  const body = (await request.json()) as { provider?: string; apiKey?: string; model?: string };

  if (!body.provider || !VALID_PROVIDERS.includes(body.provider as AiProviderId)) {
    return NextResponse.json({ error: 'A valid AI provider must be selected.' }, { status: 400 });
  }
  if (!body.apiKey || body.apiKey.trim().length === 0) {
    return NextResponse.json({ error: 'An API key is required.' }, { status: 400 });
  }

  saveAiSettings({ provider: body.provider as AiProviderId, apiKey: body.apiKey.trim(), model: body.model?.trim() || undefined });
  return NextResponse.json(getAiSettingsStatus());
}

export async function DELETE() {
  clearAiSettings();
  return NextResponse.json(getAiSettingsStatus());
}
