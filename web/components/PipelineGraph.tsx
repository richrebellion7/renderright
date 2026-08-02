'use client';

import { Check, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { PIPELINE_STAGES, deriveStageStatuses, type StageStatus } from '@/lib/pipelineStages';
import type { TransitionLogEntry } from '@/lib/types';

const STATUS_STYLES: Record<StageStatus, string> = {
  pending: 'bg-secondary text-muted-foreground border-border',
  active: 'bg-primary text-primary-foreground border-primary animate-pulse',
  completed: 'bg-success text-success-foreground border-success',
  failed: 'bg-destructive text-destructive-foreground border-destructive',
};

/** A compact, at-a-glance graph of every engine stage — complements the Engineering Timeline rather than replacing it (Additional Product Requirement #6). */
export function PipelineGraph({ transitions }: { transitions: TransitionLogEntry[] }) {
  const statuses = deriveStageStatuses(transitions);

  return (
    <div className="flex items-center overflow-x-auto rounded-lg border border-border bg-card p-4">
      {PIPELINE_STAGES.map((stage, index) => {
        const status = statuses[stage.key];
        return (
          <div key={stage.key} className="flex items-center">
            <div className="flex flex-col items-center gap-1.5">
              <div
                className={cn(
                  'flex h-9 w-9 items-center justify-center rounded-full border-2 text-xs font-semibold transition-colors',
                  STATUS_STYLES[status],
                )}
              >
                {status === 'completed' ? <Check className="h-4 w-4" /> : status === 'failed' ? <X className="h-4 w-4" /> : index + 1}
              </div>
              <span className={cn('text-xs', status === 'pending' ? 'text-muted-foreground' : 'font-medium text-foreground')}>
                {stage.label}
              </span>
            </div>
            {index < PIPELINE_STAGES.length - 1 && (
              <div
                className={cn(
                  'mx-2 h-0.5 w-8 shrink-0 transition-colors',
                  status === 'completed' ? 'bg-success' : 'bg-border',
                )}
              />
            )}
          </div>
        );
      })}
    </div>
  );
}
