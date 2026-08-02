'use client';

import { useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { TransitionLogEntry } from '@/lib/types';

/**
 * The permanent Engineering Timeline (Section 12/14-15) — a chronological activity feed
 * styled after GitHub Actions' job log / Linear's activity feed. Not a loading view that
 * gets replaced: this same component renders identically live during a run and when
 * revisited afterward (Additional Product Requirement #7), since both read from the
 * exact same transitions array (streamed live, or loaded from the persisted JSON record).
 */
export function EngineeringTimeline({ transitions }: { transitions: TransitionLogEntry[] }) {
  const [expanded, setExpanded] = useState<Set<number>>(new Set());

  function toggle(index: number) {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(index)) next.delete(index);
      else next.add(index);
      return next;
    });
  }

  if (transitions.length === 0) {
    return <p className="text-sm text-muted-foreground">Waiting for the run to start…</p>;
  }

  return (
    <ol className="space-y-1">
      {transitions.map((entry, index) => {
        const isOpen = expanded.has(index);
        const isError = entry.toState === 'ERROR';
        return (
          <li key={index} className="rounded-md border border-border bg-card">
            <button
              type="button"
              onClick={() => toggle(index)}
              className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm hover:bg-accent/50"
            >
              {isOpen ? <ChevronDown className="h-3.5 w-3.5 shrink-0" /> : <ChevronRight className="h-3.5 w-3.5 shrink-0" />}
              <span className="w-24 shrink-0 font-mono text-xs text-muted-foreground">
                {new Date(entry.timestamp).toLocaleTimeString()}
              </span>
              <span className={cn('shrink-0 font-medium', isError && 'text-destructive')}>{entry.toState}</span>
              <span className="truncate text-muted-foreground">{entry.event}</span>
            </button>
            {isOpen && (
              <div className="border-t border-border px-4 py-3">
                <pre className="max-h-64 overflow-auto rounded-md bg-secondary p-3 text-xs">
                  {JSON.stringify(entry.payload, null, 2)}
                </pre>
              </div>
            )}
          </li>
        );
      })}
    </ol>
  );
}
