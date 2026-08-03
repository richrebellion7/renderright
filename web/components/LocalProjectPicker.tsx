'use client';

import { useState } from 'react';
import { AlertTriangle, ChevronUp, Folder, FolderOpen, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { RepositoryCard } from '@/components/RepositoryCard';
import type { DirectoryListing } from '@/lib/localFilesystem';
import type { ProjectValidationFailure, RepositorySummary } from '@/lib/types';

const fetcher = (url: string) => fetch(url).then((res) => res.json());

interface LocalProjectPickerProps {
  repository: RepositorySummary | null;
  onSelectRepository: (repository: RepositorySummary) => void;
}

/**
 * Local Development mode's project-selection flow (Part 1, v4 handoff): a VS Code-style
 * "Open Folder" dialog, not an always-visible filesystem tree. Browsing is contained
 * inside an explicit modal the user opts into; the page itself only ever shows a "Select
 * Project Folder" prompt, a friendly validation error, or the selected repository's card
 * — never a raw directory listing starting from the filesystem root. A real absolute path
 * still requires server-side directory listing (see localFilesystem.ts's header comment
 * for why the browser's own File System Access API can't supply one to a Node backend);
 * this component just stops presenting that as an open-ended filesystem browser.
 */
export function LocalProjectPicker({ repository, onSelectRepository }: LocalProjectPickerProps) {
  const [open, setOpen] = useState(false);
  const [listing, setListing] = useState<DirectoryListing | null>(null);
  const [loading, setLoading] = useState(false);
  const [validating, setValidating] = useState(false);
  const [error, setError] = useState<ProjectValidationFailure | null>(null);

  function navigate(path?: string) {
    setLoading(true);
    const url = path ? `/api/filesystem/browse?path=${encodeURIComponent(path)}` : '/api/filesystem/browse';
    fetcher(url)
      .then((data: DirectoryListing) => setListing(data))
      .finally(() => setLoading(false));
  }

  function openPicker() {
    setError(null);
    setOpen(true);
    if (!listing) navigate();
  }

  async function selectCurrentFolder() {
    if (!listing) return;
    setValidating(true);
    try {
      const response = await fetch('/api/filesystem/select', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: listing.path }),
      });
      const result = await response.json();
      setOpen(false);
      if (result.ok) {
        setError(null);
        onSelectRepository(result.repository);
      } else {
        setError(result as ProjectValidationFailure);
      }
    } finally {
      setValidating(false);
    }
  }

  const dialog = (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Select Project Folder</DialogTitle>
          <DialogDescription>Navigate to your project&apos;s folder, then select it.</DialogDescription>
        </DialogHeader>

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
                <button
                  key={entry.path}
                  type="button"
                  onClick={() => navigate(entry.path)}
                  className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted/50"
                >
                  <Folder className="h-4 w-4 shrink-0 text-muted-foreground" />
                  <span className="truncate">{entry.name}</span>
                  {entry.isGitRepository && <span className="ml-auto shrink-0 text-[10px] text-muted-foreground">git</span>}
                </button>
              ))}
          </div>
        </div>

        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button onClick={selectCurrentFolder} disabled={!listing || loading || validating}>
            {validating && <Loader2 className="h-4 w-4 animate-spin" />}
            Select This Folder
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );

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
          <Button variant="outline" size="sm" onClick={openPicker}>
            Choose Different Folder
          </Button>
        </>
      ) : (
        <button
          type="button"
          onClick={openPicker}
          className="flex w-full flex-col items-center justify-center gap-3 rounded-lg border-2 border-dashed border-border py-12 text-center transition-colors hover:border-primary/50 hover:bg-muted/30"
        >
          <FolderOpen className="h-8 w-8 text-muted-foreground" />
          <span className="text-sm font-medium">Select Project Folder</span>
          <span className="text-xs text-muted-foreground">Choose the folder on this machine that contains your project</span>
        </button>
      )}

      {dialog}
    </div>
  );
}
