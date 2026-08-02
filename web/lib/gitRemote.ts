// Derives a GitHub owner/repo pair from a local repository's own `git remote` (Section
// 8) — the natural, minimal consequence of supporting more than one local repository,
// not a new subsystem. Returns undefined (never throws) when there's no parseable
// GitHub-style remote — callers fall back to the fixed environment-variable
// configuration in that case, exactly as every prior milestone's CLI usage already does.
import { execFileSync } from 'node:child_process';

export interface RemoteRepo {
  owner: string;
  repo: string;
}

const HTTPS_PATTERN = /^https?:\/\/(?:[^@/]+@)?github\.com\/([^/]+)\/([^/.]+)(?:\.git)?\/?$/;
const SSH_PATTERN = /^git@github\.com:([^/]+)\/([^/.]+)(?:\.git)?$/;

export function parseGithubRemote(remoteUrl: string): RemoteRepo | undefined {
  const trimmed = remoteUrl.trim();
  const httpsMatch = HTTPS_PATTERN.exec(trimmed);
  if (httpsMatch) {
    return { owner: httpsMatch[1], repo: httpsMatch[2] };
  }
  const sshMatch = SSH_PATTERN.exec(trimmed);
  if (sshMatch) {
    return { owner: sshMatch[1], repo: sshMatch[2] };
  }
  return undefined;
}

export function getRepositoryGithubRemote(repositoryPath: string): RemoteRepo | undefined {
  try {
    const url = execFileSync('git', ['remote', 'get-url', 'origin'], {
      cwd: repositoryPath,
      stdio: ['ignore', 'pipe', 'ignore'],
    })
      .toString()
      .trim();
    return parseGithubRemote(url);
  } catch {
    return undefined;
  }
}
