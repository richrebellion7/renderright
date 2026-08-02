'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import useSWR from 'swr';
import { Loader2 } from 'lucide-react';
import { TopBar } from '@/components/TopBar';
import { RepositoryCard } from '@/components/RepositoryCard';
import { Button } from '@/components/ui/button';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import type { RepositorySummary, UrlMode } from '@/lib/types';

const fetcher = (url: string) => fetch(url).then((res) => res.json());

export default function LandingPage() {
  const router = useRouter();
  const { data: repositories, isLoading } = useSWR<RepositorySummary[]>('/api/repositories', fetcher);
  const [selectedPath, setSelectedPath] = useState<string | undefined>(undefined);
  const [urlMode, setUrlMode] = useState<UrlMode>('local-dev');
  const [targetUrl, setTargetUrl] = useState('');
  const [starting, setStarting] = useState(false);

  const selectedRepository = repositories?.find((r) => r.path === selectedPath);

  function handleSelect(repository: RepositorySummary) {
    setSelectedPath(repository.path);
    if (urlMode === 'local-dev' && repository.suggestedLocalUrl) {
      setTargetUrl(repository.suggestedLocalUrl);
    }
  }

  async function handleAnalyze() {
    if (!selectedPath || !targetUrl) return;
    setStarting(true);
    try {
      const response = await fetch('/api/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ repositoryPath: selectedPath, targetUrl, urlMode }),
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
          <p className="text-muted-foreground">
            Deterministic visual-bug detection and repair — select a local repository to analyze.
          </p>
        </div>

        <section className="space-y-4">
          <h2 className="text-sm font-medium text-muted-foreground">1. Select a repository</h2>
          {isLoading && (
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" /> Scanning for local repositories…
            </div>
          )}
          {!isLoading && repositories?.length === 0 && (
            <p className="text-sm text-muted-foreground">
              No local git repositories found. Set the REPO_ROOTS environment variable to a directory containing
              your checkouts.
            </p>
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            {repositories?.map((repository) => (
              <RepositoryCard
                key={repository.path}
                repository={repository}
                selected={repository.path === selectedPath}
                onSelect={() => handleSelect(repository)}
              />
            ))}
          </div>
        </section>

        {selectedRepository && (
          <section className="space-y-4">
            <h2 className="text-sm font-medium text-muted-foreground">2. Target URL</h2>
            <Tabs
              value={urlMode}
              onValueChange={(value) => {
                const mode = value as UrlMode;
                setUrlMode(mode);
                if (mode === 'local-dev' && selectedRepository.suggestedLocalUrl) {
                  setTargetUrl(selectedRepository.suggestedLocalUrl);
                } else if (mode === 'deployed') {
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

        <div className="flex justify-center">
          <Button size="lg" disabled={!selectedPath || !targetUrl || starting} onClick={handleAnalyze}>
            {starting && <Loader2 className="h-4 w-4 animate-spin" />}
            Analyze
          </Button>
        </div>
      </main>
    </div>
  );
}
