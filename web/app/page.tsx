'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import useSWR from 'swr';
import { FolderCog, Github, Loader2 } from 'lucide-react';
import { TopBar } from '@/components/TopBar';
import { RepositoryCard } from '@/components/RepositoryCard';
import { FolderBrowser } from '@/components/FolderBrowser';
import { GithubRepoPicker, type GithubRepositorySummary } from '@/components/GithubRepoPicker';
import { ModeCard } from '@/components/ModeCard';
import { Button } from '@/components/ui/button';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import type { RepositorySourceMode, RepositorySummary, UrlMode } from '@/lib/types';

const fetcher = (url: string) => fetch(url).then((res) => res.json());

export default function LandingPage() {
  const router = useRouter();
  const [mode, setMode] = useState<RepositorySourceMode | null>(null);

  // Local mode state
  const { data: repositories, isLoading } = useSWR<RepositorySummary[]>('/api/repositories', fetcher);
  const [selectedLocalRepo, setSelectedLocalRepo] = useState<RepositorySummary | null>(null);
  const [urlMode, setUrlMode] = useState<UrlMode>('local-dev');

  // GitHub mode state
  const [selectedGithubRepo, setSelectedGithubRepo] = useState<GithubRepositorySummary | null>(null);

  const [targetUrl, setTargetUrl] = useState('');
  const [starting, setStarting] = useState(false);

  function selectLocalRepo(repository: RepositorySummary) {
    setSelectedLocalRepo(repository);
    if (urlMode === 'local-dev' && repository.suggestedLocalUrl) {
      setTargetUrl(repository.suggestedLocalUrl);
    }
  }

  const readyToAnalyze =
    mode === 'local' ? Boolean(selectedLocalRepo && targetUrl) : Boolean(selectedGithubRepo && targetUrl);

  async function handleAnalyze() {
    if (!readyToAnalyze) return;
    setStarting(true);
    try {
      const body =
        mode === 'local'
          ? { source: 'local', repositoryPath: selectedLocalRepo!.path, targetUrl, urlMode }
          : {
              source: 'github',
              githubOwner: selectedGithubRepo!.owner,
              githubRepoName: selectedGithubRepo!.name,
              githubDefaultBranch: selectedGithubRepo!.defaultBranch,
              targetUrl,
            };
      const response = await fetch('/api/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await response.json();
      router.push(`/analyze/${data.runId}`);
    } finally {
      setStarting(false);
    }
  }

  return (
    <div className="min-h-screen">
      <TopBar />
      <main className="container max-w-4xl space-y-10 py-16">
        <div className="space-y-3 text-center">
          <h1 className="text-3xl font-semibold tracking-tight">RenderRight</h1>
          <p className="text-muted-foreground">Deterministic visual-bug detection and repair, made visible.</p>
          <p className="text-xs text-muted-foreground">
            Detection, repair, and verification work out of the box. GitHub and an AI provider are both optional —
            connect them below or later from{' '}
            <Link href="/settings" className="text-primary underline">
              Settings
            </Link>
            .
          </p>
        </div>

        <section className="space-y-4">
          <h2 className="text-sm font-medium text-muted-foreground">1. How are you working?</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <ModeCard
              icon={FolderCog}
              title="Local Development"
              description="Analyze a repository on this machine against a local dev server. No sign-in required."
              selected={mode === 'local'}
              onSelect={() => {
                setMode('local');
                setSelectedGithubRepo(null);
              }}
            />
            <ModeCard
              icon={Github}
              title="GitHub Repository"
              description="Connect GitHub, pick a repository from your account, and analyze its deployed website."
              selected={mode === 'github'}
              onSelect={() => {
                setMode('github');
                setSelectedLocalRepo(null);
                setUrlMode('deployed');
              }}
            />
          </div>
        </section>

        {mode === 'local' && (
          <section className="space-y-4">
            <h2 className="text-sm font-medium text-muted-foreground">2. Select a local repository</h2>

            {isLoading && (
              <div className="flex items-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" /> Scanning for local repositories…
              </div>
            )}
            {!isLoading && repositories && repositories.length > 0 && (
              <div className="grid gap-4 sm:grid-cols-2">
                {repositories.map((repository) => (
                  <RepositoryCard
                    key={repository.path}
                    repository={repository}
                    selected={repository.path === selectedLocalRepo?.path}
                    onSelect={() => selectLocalRepo(repository)}
                  />
                ))}
              </div>
            )}

            <details className="text-sm" open={!repositories || repositories.length === 0}>
              <summary className="cursor-pointer select-none text-muted-foreground">
                Browse for another folder
              </summary>
              <div className="mt-2">
                <FolderBrowser onSelectRepository={selectLocalRepo} />
              </div>
            </details>

            {selectedLocalRepo && (
              <p className="text-sm text-foreground/80">
                Selected: <span className="font-mono">{selectedLocalRepo.path}</span>
              </p>
            )}
          </section>
        )}

        {mode === 'github' && (
          <section className="space-y-4">
            <h2 className="text-sm font-medium text-muted-foreground">2. Select a repository</h2>
            <GithubRepoPicker onSelectRepository={setSelectedGithubRepo} />
          </section>
        )}

        {mode === 'local' && selectedLocalRepo && (
          <section className="space-y-4">
            <h2 className="text-sm font-medium text-muted-foreground">3. Target URL</h2>
            <Tabs
              value={urlMode}
              onValueChange={(value) => {
                const nextMode = value as UrlMode;
                setUrlMode(nextMode);
                if (nextMode === 'local-dev' && selectedLocalRepo.suggestedLocalUrl) {
                  setTargetUrl(selectedLocalRepo.suggestedLocalUrl);
                } else if (nextMode === 'deployed') {
                  setTargetUrl('');
                }
              }}
            >
              <TabsList>
                <TabsTrigger value="local-dev">Local Development Server</TabsTrigger>
                <TabsTrigger value="deployed">Deployed URL</TabsTrigger>
              </TabsList>
            </Tabs>
            <input
              type="text"
              value={targetUrl}
              onChange={(event) => setTargetUrl(event.target.value)}
              placeholder={urlMode === 'local-dev' ? 'http://localhost:5173' : 'https://your-app.example.com'}
              className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm shadow-sm focus:outline-none focus:ring-2 focus:ring-ring"
            />
          </section>
        )}

        {mode === 'github' && selectedGithubRepo && (
          <section className="space-y-4">
            <h2 className="text-sm font-medium text-muted-foreground">3. Website</h2>
            <input
              type="text"
              value={targetUrl}
              onChange={(event) => setTargetUrl(event.target.value)}
              placeholder="https://your-app.example.com"
              className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm shadow-sm focus:outline-none focus:ring-2 focus:ring-ring"
            />
            {/* Part 2: displayed plainly, never cross-validated against each other. */}
            <div className="grid grid-cols-2 gap-3 rounded-md border border-border p-3 text-sm">
              <div>
                <p className="text-xs text-muted-foreground">Repository</p>
                <p className="font-mono">{selectedGithubRepo.fullName}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Website</p>
                <p className="truncate font-mono">{targetUrl || '—'}</p>
              </div>
            </div>
          </section>
        )}

        {mode && (
          <div className="flex justify-center">
            <Button size="lg" disabled={!readyToAnalyze || starting} onClick={handleAnalyze}>
              {starting && <Loader2 className="h-4 w-4 animate-spin" />}
              Analyze
            </Button>
          </div>
        )}
      </main>
    </div>
  );
}
