'use client';

import { useState } from 'react';
import { AlertTriangle, FolderOpen, Laptop, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { RepositoryCard } from '@/components/RepositoryCard';
import type { ProjectValidationFailure, RepositorySummary } from '@/lib/types';

interface LocalProjectPickerProps {
  repository: RepositorySummary | null;
  onSelectRepository: (repository: RepositorySummary) => void;
  /** Whether THIS server process can open a native OS folder dialog — undefined while
   * that's still being checked, false on a hosted/cloud deployment with no desktop
   * session. Not an error state: RenderRight Desktop and RenderRight Cloud are two
   * equally first-class ways to run the product, not a working mode and a broken one. */
  nativePickerAvailable: boolean | undefined;
}

const CLONE_COMMANDS = [
  'git clone https://github.com/richrebellion7/renderright',
  'cd renderright && npm install',
  'npm run dev --workspace=web',
].join('\n');

/**
 * Local Development mode's project-selection flow (v6 handoff). On RenderRight Desktop
 * (the server sharing a machine with its own user), clicking "Browse for Project" opens a
 * real native OS folder dialog (see nativeFolderPicker.ts) — never an in-app file
 * explorer. On RenderRight Cloud, this mode simply runs somewhere else: it shows how to
 * launch RenderRight Desktop instead of a picker that could only ever fail, framed as a
 * second first-class environment rather than a missing feature.
 */
export function LocalProjectPicker({ repository, onSelectRepository, nativePickerAvailable }: LocalProjectPickerProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<ProjectValidationFailure | null>(null);

  async function browse() {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch('/api/filesystem/browse-native', { method: 'POST' });
      const result = await response.json();
      if (result.cancelled) return;
      if (result.ok) {
        onSelectRepository(result.repository as RepositorySummary);
      } else {
        setError(result as ProjectValidationFailure);
      }
    } finally {
      setLoading(false);
    }
  }

  if (nativePickerAvailable === undefined) {
    return (
      <div className="flex items-center gap-2 py-8 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" /> Checking this environment…
      </div>
    );
  }

  if (!nativePickerAvailable) {
    return (
      <div className="space-y-4 rounded-lg border border-border bg-muted/20 p-6">
        <div className="flex items-center gap-2">
          <Laptop className="h-5 w-5 text-primary" />
          <h3 className="font-medium">RenderRight Desktop</h3>
        </div>
        <p className="text-sm text-muted-foreground">
          Local Development analyzes your own machine — your real working copy, your local dev server, real git
          operations. It runs on RenderRight Desktop, separately from this hosted RenderRight Cloud deployment.
        </p>
        <div>
          <p className="mb-1.5 text-xs font-medium text-muted-foreground">Run it locally:</p>
          <pre className="overflow-x-auto rounded-md bg-background p-3 font-mono text-xs">{CLONE_COMMANDS}</pre>
        </div>
        <p className="text-xs text-muted-foreground">
          Open <span className="font-mono">http://localhost:3000</span> once it&apos;s running — Local Development
          works immediately.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {error && (
        <div className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/5 p-4 text-sm">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
          <p className="text-foreground/90">{error.message}</p>
        </div>
      )}

      {repository ? (
        <>
          <RepositoryCard repository={repository} />
          <Button variant="outline" size="sm" onClick={browse} disabled={loading}>
            {loading && <Loader2 className="h-4 w-4 animate-spin" />}
            Choose Different Folder
          </Button>
        </>
      ) : (
        <button
          type="button"
          onClick={browse}
          disabled={loading}
          className="flex w-full flex-col items-center justify-center gap-3 rounded-lg border-2 border-dashed border-border py-12 text-center transition-colors hover:border-primary/50 hover:bg-muted/30 disabled:pointer-events-none disabled:opacity-70"
        >
          {loading ? (
            <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
          ) : (
            <FolderOpen className="h-8 w-8 text-muted-foreground" />
          )}
          <span className="text-sm font-medium">{loading ? 'Waiting for folder selection…' : 'Browse for Project'}</span>
          <span className="text-xs text-muted-foreground">Opens this computer's native folder picker</span>
        </button>
      )}
    </div>
  );
}
