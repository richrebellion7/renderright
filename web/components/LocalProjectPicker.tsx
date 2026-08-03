'use client';

import { useState } from 'react';
import { AlertTriangle, FolderOpen, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { RepositoryCard } from '@/components/RepositoryCard';
import type { ProjectValidationFailure, RepositorySummary } from '@/lib/types';

interface LocalProjectPickerProps {
  repository: RepositorySummary | null;
  onSelectRepository: (repository: RepositorySummary) => void;
}

/**
 * Local Development mode's project-selection flow (Part 1, v5 handoff): clicking "Browse
 * for Project" asks the server to open a real native OS folder dialog on its own desktop
 * (see nativeFolderPicker.ts) — never an in-app file explorer. The dialog closes, and
 * only then does this component receive either a validated repository or a friendly
 * explanation of what's wrong; there is no directory-navigation state in here at all.
 */
export function LocalProjectPicker({ repository, onSelectRepository }: LocalProjectPickerProps) {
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
