// Server-side helpers for reading the connected GitHub session (v2 productization, Part
// 3) — the one place the web layer reads a user's real OAuth access token, always via
// Auth.js's own session, never from a form field or a stored secret.
import { Octokit } from '@octokit/rest';
import { auth } from './auth';

export async function getGithubAccessToken(): Promise<string | undefined> {
  const session = await auth();
  return session?.githubAccessToken;
}

export async function getGithubUser(): Promise<{ login: string; avatarUrl?: string } | undefined> {
  const session = await auth();
  if (!session?.user) return undefined;
  return { login: session.user.name ?? 'GitHub user', avatarUrl: session.user.image ?? undefined };
}

export interface GithubRepositorySummary {
  owner: string;
  name: string;
  fullName: string;
  defaultBranch: string;
  private: boolean;
  updatedAt: string | null;
}

/** Every repository the connected GitHub account can push to, newest-updated first —
 * the GitHub Mode picker's data source (Part 1). Real Octokit call against the user's
 * own OAuth token; nothing here is discovered or browsed anonymously. */
export async function listAuthenticatedGithubRepositories(): Promise<GithubRepositorySummary[]> {
  const token = await getGithubAccessToken();
  if (!token) return [];

  const octokit = new Octokit({ auth: token });
  const repos = await octokit.paginate(octokit.repos.listForAuthenticatedUser, {
    sort: 'updated',
    per_page: 100,
    affiliation: 'owner,collaborator,organization_member',
  });

  return repos.map((repo) => ({
    owner: repo.owner.login,
    name: repo.name,
    fullName: repo.full_name,
    defaultBranch: repo.default_branch ?? 'main',
    private: repo.private,
    updatedAt: repo.updated_at ?? null,
  }));
}

/**
 * Determines a GitHub-sourced repository's capability tier via the GitHub Contents API —
 * no local clone, ever (Section 10's "no cloning" principle holds for browsing/discovery;
 * this is a single, read-only metadata lookup against a repository the user explicitly
 * selected, not a checkout). Mirrors localFilesystem.ts's hasKnownPlaygroundStructure
 * marker exactly, just read remotely instead of from disk.
 */
export async function detectGithubCapabilityTier(
  token: string,
  owner: string,
  repo: string,
): Promise<'full-analysis' | 'visual-detection-only'> {
  const octokit = new Octokit({ auth: token });
  try {
    await octokit.repos.getContent({ owner, repo, path: 'playground/src/components/ProductCard.tsx' });
    return 'full-analysis';
  } catch {
    return 'visual-detection-only';
  }
}
