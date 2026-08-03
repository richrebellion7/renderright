import type { AiProviderId } from './types';

/** Plain product copy for each provider — the Settings page never mentions an
 * environment variable name (Part 5 of the v2 handoff). */
export const AI_PROVIDER_OPTIONS: Array<{
  id: AiProviderId;
  label: string;
  description: string;
  getKeyUrl: string;
  recommended?: boolean;
}> = [
  {
    id: 'gemini',
    label: 'Google Gemini',
    description: 'Recommended — Gemini offers a generous free tier, enough to try Design Review at no cost.',
    getKeyUrl: 'https://aistudio.google.com/apikey',
    recommended: true,
  },
  {
    id: 'anthropic',
    label: 'Anthropic Claude',
    description: 'Claude models, via your own Anthropic API key.',
    getKeyUrl: 'https://console.anthropic.com/settings/keys',
  },
  {
    id: 'openai',
    label: 'OpenAI',
    description: 'GPT models, via your own OpenAI API key.',
    getKeyUrl: 'https://platform.openai.com/api-keys',
  },
  {
    id: 'openrouter',
    label: 'OpenRouter',
    description: 'Route to any model OpenRouter supports, via your own OpenRouter API key.',
    getKeyUrl: 'https://openrouter.ai/keys',
  },
];
