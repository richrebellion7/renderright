// The generic AI provider interface (v2 productization, "Bring Your Own AI"). Every
// place in this project that calls an LLM (Design Review's five category calls,
// Implement's patch-generation call) goes through this interface, never a
// provider-specific SDK directly — swapping providers is a config change, never a code
// change to designReview/index.ts or implement.ts.
export type AiProviderId = 'gemini' | 'anthropic' | 'openai' | 'openrouter';

export const AI_PROVIDER_IDS: readonly AiProviderId[] = ['gemini', 'anthropic', 'openai', 'openrouter'];

export const AI_PROVIDER_LABELS: Record<AiProviderId, string> = {
  gemini: 'Google Gemini',
  anthropic: 'Anthropic Claude',
  openai: 'OpenAI',
  openrouter: 'OpenRouter',
};

/** User-supplied connection details for one provider — never persisted or logged by
 * anything in core/; the web layer owns storage (Settings, Part 5). */
export interface ProviderConfig {
  readonly provider: AiProviderId;
  readonly apiKey: string;
  /** Optional override of the provider's default model. */
  readonly model?: string;
}

export interface AiImageInput {
  readonly mediaType: 'image/png';
  readonly base64Data: string;
}

export interface AiGenerateParams {
  readonly prompt: string;
  readonly images: readonly AiImageInput[];
  readonly maxTokens: number;
}

/**
 * One real, provider-backed capability: generate text from a prompt plus images,
 * streaming incremental text deltas as they genuinely arrive (never a fabricated typing
 * animation — see Additional Product Requirement #9 from the v1 handoff, unchanged in
 * spirit here). Every provider implementation wraps its own SDK's streaming API to
 * satisfy this exact same shape.
 */
export interface AiProvider {
  readonly id: AiProviderId;
  readonly model: string;
  generateText(params: AiGenerateParams, onTextDelta?: (delta: string) => void): Promise<string>;
}

/**
 * Thrown by a provider's connection test (or surfaced by the web layer) when a
 * configured key is rejected by the provider itself — distinct from "no provider
 * configured at all" (MissingProviderConfigError below).
 */
export class ProviderAuthError extends Error {
  constructor(providerId: AiProviderId, detail: string) {
    super(`${AI_PROVIDER_LABELS[providerId]} rejected the provided API key: ${detail}`);
    this.name = 'ProviderAuthError';
  }
}

/**
 * Thrown when no AI provider has been configured at all. Mirrors
 * MissingGitHubConfigError's established pattern (Milestone 10): a routine runtime
 * condition, not an implementation failure — callers catch this specifically and report
 * it as a deterministic, visible outcome. The message is deliberately plain product
 * language (Part 5 of the v2 handoff) — never an environment variable name.
 */
export class MissingProviderConfigError extends Error {
  constructor() {
    super('No AI provider has been configured.');
    this.name = 'MissingProviderConfigError';
  }
}
