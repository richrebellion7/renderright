'use client';

import { useEffect, useState } from 'react';
import { CheckCircle2, ChevronUp, Eye, Folder, GitBranch, Loader2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import type { RepositorySummary } from '@/lib/types';

interface DirectoryEntry {
  name: string;
  path: string;
  isGitRepository: boolean;
  repository?: RepositorySummary;
}

interface DirectoryListing {
  path: string;
  parentPath: string | null;
  entries: DirectoryEntry[];
}

const fetcher = (url: string) => fetch(url).then((res) => res.json());

/**
 * The server-side folder browser (Part 1 of the v2 handoff, Local Development Mode) —
 * replaces the old hardcoded single-repository card. Lets the user navigate any
 * directory on the machine running this server and pick a real git repository from it.
 */
export function FolderBrowser({ onSelectRepository }: { onSelectRepository: (repository: RepositorySummary) => void }) {
  const [listing, setListing] = useState<DirectoryListing | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedPath, setSelectedPath] = useState<string | null>(null);

  function navigate(path?: string) {
    setLoading(true);
    const url = path ? `/api/filesystem/browse?path=${encodeURIComponent(path)}` : '/api/filesystem/browse';
    fetcher(url)
      .then((data: DirectoryListing) => setListing(data))
      .finally(() => setLoading(false));
  }

  useEffect(() => {
    navigate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="rounded-lg border border-border">
      <div className="flex items-center gap-2 border-b border-border bg-muted/30 px-3 py-2">
        <Button
          variant="ghost"
          size="sm"
          className="px-2"
          onClick={() => listing?.parentPath && navigate(listing.parentPath)}
          disabled={!listing?.parentPath || loading}
        >
          <ChevronUp className="h-4 w-4" />
        </Button>
        <p className="truncate font-mono text-xs text-muted-foreground" title={listing?.path}>
          {listing?.path ?? 'Loading…'}
        </p>
      </div>

      <div className="max-h-72 overflow-y-auto p-1">
        {loading && (
          <div className="flex items-center justify-center py-8">
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          </div>
        )}
        {!loading && listing?.entries.length === 0 && (
          <p className="p-4 text-center text-sm text-muted-foreground">No subfolders here.</p>
        )}
        {!loading &&
          listing?.entries.map((entry) => (
            <div
              key={entry.path}
              className={cn(
                'flex items-center justify-between gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-muted/50',
                selectedPath === entry.path && 'bg-primary/5 ring-1 ring-primary',
              )}
            >
              <button
                type="button"
                onClick={() => (entry.isGitRepository ? setSelectedPath(entry.path) : navigate(entry.path))}
                className="flex min-w-0 flex-1 items-center gap-2 text-left"
              >
                <Folder className="h-4 w-4 shrink-0 text-muted-foreground" />
                <span className="truncate">{entry.name}</span>
                {entry.isGitRepository && entry.repository && (
                  <Badge
                    variant={entry.repository.capabilityTier === 'full-analysis' ? 'success' : 'secondary'}
                    className="ml-1 flex shrink-0 items-center gap-1 text-[10px]"
                  >
                    {entry.repository.capabilityTier === 'full-analysis' ? (
                      <CheckCircle2 className="h-2.5 w-2.5" />
                    ) : (
                      <Eye className="h-2.5 w-2.5" />
                    )}
                    <GitBranch className="h-2.5 w-2.5" />
                    {entry.repository.currentBranch}
                  </Badge>
                )}
              </button>
              {entry.isGitRepository && (
                <div className="flex shrink-0 items-center gap-1">
                  <Button variant="ghost" size="sm" className="px-2 text-xs" onClick={() => navigate(entry.path)}>
                    Open
                  </Button>
                  <Button
                    size="sm"
                    className="px-2 text-xs"
                    onClick={() => entry.repository && onSelectRepository(entry.repository)}
                  >
                    Select
                  </Button>
                </div>
              )}
            </div>
          ))}
      </div>
    </div>
  );
}
