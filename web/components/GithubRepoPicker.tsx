'use client';

import { useState } from 'react';
import { signIn, useSession } from 'next-auth/react';
import useSWR from 'swr';
import { AlertTriangle, Github, Loader2, Lock, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';

const fetcher = (url: string) => fetch(url).then((res) => res.json());

export interface GithubRepositorySummary {
  owner: string;
  name: string;
  fullName: string;
  defaultBranch: string;
  private: boolean;
  updatedAt: string | null;
}

interface GithubSessionStatus {
  connected: boolean;
  oauthConfigured: boolean;
}

/**
 * GitHub Mode's repository step (Part 1 of the v2 handoff): sign in, then pick from the
 * authenticated account's real repositories — never a typed owner/repo, never a token.
 */
export function GithubRepoPicker({
  onSelectRepository,
}: {
  onSelectRepository: (repository: GithubRepositorySummary) => void;
}) {
  const { data: session, status } = useSession();
  const { data: githubStatus } = useSWR<GithubSessionStatus>('/api/github/session', fetcher);
  const [query, setQuery] = useState('');
  const [selectedFullName, setSelectedFullName] = useState<string | null>(null);

  const { data: repositories, isLoading } = useSWR<GithubRepositorySummary[]>(
    session ? '/api/github/repositories' : null,
    fetcher,
  );

  if (status === 'loading' || !githubStatus) {
    return (
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" /> Checking GitHub connection…
      </div>
    );
  }

  if (!githubStatus.oauthConfigured) {
    return (
      <div className="rounded-lg border border-warning/30 bg-warning/5 p-6 text-center">
        <AlertTriangle className="mx-auto mb-3 h-8 w-8 text-warning" />
        <p className="mb-1 text-sm font-medium">GitHub sign-in isn&apos;t set up on this server yet.</p>
        <p className="text-sm text-muted-foreground">
          Whoever runs this RenderRight instance needs to connect a GitHub OAuth App before anyone can sign in here.
          Local Development mode doesn&apos;t need this — it works right now with no sign-in at all.
        </p>
      </div>
    );
  }

  if (!session) {
    return (
      <div className="rounded-lg border border-border p-6 text-center">
        <Github className="mx-auto mb-3 h-8 w-8 text-muted-foreground" />
        <p className="mb-3 text-sm text-muted-foreground">
          Connect your GitHub account to pick a repository and unlock branch/PR/Issue creation later.
        </p>
        <Button onClick={() => signIn('github')}>
          <Github className="h-4 w-4" /> Sign in with GitHub
        </Button>
      </div>
    );
  }

  const filtered = repositories?.filter((repo) => repo.fullName.toLowerCase().includes(query.toLowerCase()));

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <Github className="h-4 w-4" />
        Connected as <strong className="text-foreground">{session.user?.name}</strong>
      </div>

      <div className="relative">
        <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
        <input
          type="text"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search your repositories…"
          className="w-full rounded-md border border-input bg-background py-2 pl-8 pr-3 text-sm shadow-sm focus:outline-none focus:ring-2 focus:ring-ring"
        />
      </div>

      <div className="max-h-72 space-y-1 overflow-y-auto rounded-lg border border-border p-1">
        {isLoading && (
          <div className="flex justify-center py-6">
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          </div>
        )}
        {!isLoading && filtered?.length === 0 && (
          <p className="p-4 text-center text-sm text-muted-foreground">No repositories match.</p>
        )}
        {filtered?.map((repo) => (
          <button
            key={repo.fullName}
            type="button"
            onClick={() => {
              setSelectedFullName(repo.fullName);
              onSelectRepository(repo);
            }}
            className={`flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted/50 ${
              selectedFullName === repo.fullName ? 'bg-primary/5 ring-1 ring-primary' : ''
            }`}
          >
            <span className="truncate">{repo.fullName}</span>
            {repo.private && (
              <Badge variant="secondary" className="flex shrink-0 items-center gap-1 text-[10px]">
                <Lock className="h-2.5 w-2.5" /> Private
              </Badge>
            )}
          </button>
        ))}
      </div>
    </div>
  );
}
