// Thin Octokit wrapper — every other Octokit-touching module receives its client and
// config from here rather than constructing its own or reading process.env directly.
import { Octokit } from '@octokit/rest';
import { MissingGitHubConfigError } from '../types.js';

/**
 * GitHub authentication and target-repository configuration, read from environment
 * variables (documented here — no new configuration file):
 *   GITHUB_TOKEN       (required) — a token with permission to open PRs and Issues
 *   GITHUB_REPO_OWNER  (required) — the target repository's owner/org
 *   GITHUB_REPO_NAME   (required) — the target repository's name
 *   GITHUB_BASE_BRANCH (optional) — the branch PRs target; defaults to 'main'
 */
export interface GithubConfig {
  readonly token: string;
  readonly owner: string;
  readonly repo: string;
  readonly baseBranch: string;
}

/**
 * v1 productization: owner/repo (and optionally baseBranch) may be supplied explicitly —
 * derived by the web layer from a selected local repository's own `git remote` (Section
 * 8 of the v1 handoff) — taking precedence over the corresponding environment variable.
 *
 * v2 productization (Part 3): `token` may also be supplied explicitly — the web layer's
 * resolved GitHub OAuth session token, when the user has connected GitHub, taking
 * precedence over GITHUB_TOKEN. Users never type a token themselves either way; this
 * only changes *where* the web layer sources it from (a signed-in session vs. a
 * self-hosted operator's env var), never how it reaches core/. Additive throughout:
 * omitted entirely, behavior is identical to before any of this existed.
 */
export interface GithubConfigOverrides {
  token?: string;
  owner?: string;
  repo?: string;
  baseBranch?: string;
}

/**
 * Reads and validates GitHub configuration from the environment (or the given
 * overrides). Throws MissingGitHubConfigError (never a plain Error) when a required
 * value is absent — this is a routine runtime condition (Milestone 10), not an
 * implementation failure, and callers must catch it specifically rather than letting it
 * propagate as a crash. Accepts an explicit env source (defaulting to process.env) so
 * tests can exercise both the complete and incomplete cases without mutating real
 * process state.
 */
export function loadGithubConfig(env: NodeJS.ProcessEnv = process.env, overrides: GithubConfigOverrides = {}): GithubConfig {
  const token = overrides.token ?? env.GITHUB_TOKEN;
  const owner = overrides.owner ?? env.GITHUB_REPO_OWNER;
  const repo = overrides.repo ?? env.GITHUB_REPO_NAME;

  const missing: string[] = [];
  if (!token) missing.push('GITHUB_TOKEN');
  if (!owner) missing.push('GITHUB_REPO_OWNER');
  if (!repo) missing.push('GITHUB_REPO_NAME');

  if (missing.length > 0) {
    throw new MissingGitHubConfigError(missing);
  }

  return {
    token: token!,
    owner: owner!,
    repo: repo!,
    baseBranch: overrides.baseBranch ?? (env.GITHUB_BASE_BRANCH || 'main'),
  };
}

/** Constructs a single, thin, authenticated Octokit instance from an already-loaded config. */
export function createGithubClient(config: GithubConfig): Octokit {
  return new Octokit({ auth: config.token });
}
