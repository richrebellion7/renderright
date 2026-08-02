// Thin Anthropic SDK wrapper — the first and only real AI/LLM dependency in this
// project. Every prior milestone deliberately left this seam unimplemented; this is
// where it's finally filled in, scoped exactly to subjective visual/UX judgment.
import Anthropic from '@anthropic-ai/sdk';

export interface ClaudeConfig {
  readonly apiKey: string;
  readonly model: string;
}

/**
 * Thrown when ANTHROPIC_API_KEY is absent — a routine runtime condition, not an
 * implementation failure, mirroring MissingGitHubConfigError's established pattern
 * (Milestone 10): callers catch this specifically and report it as a deterministic,
 * visible outcome rather than letting it crash the run.
 */
export class MissingClaudeConfigError extends Error {
  constructor() {
    super('ANTHROPIC_API_KEY environment variable is not set — the Design Review Engine cannot run.');
    this.name = 'MissingClaudeConfigError';
  }
}

const DEFAULT_MODEL = 'claude-sonnet-5';

export function loadClaudeConfig(env: NodeJS.ProcessEnv = process.env): ClaudeConfig {
  const apiKey = env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    throw new MissingClaudeConfigError();
  }
  return { apiKey, model: env.ANTHROPIC_MODEL || DEFAULT_MODEL };
}

export function createClaudeClient(config: ClaudeConfig): Anthropic {
  return new Anthropic({ apiKey: config.apiKey });
}
