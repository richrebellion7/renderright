'use client';

import { useEffect, useRef } from 'react';
import { Loader2 } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { BeforeAfterSlider } from '@/components/BeforeAfterSlider';
import { DiffViewer } from '@/components/DiffViewer';
import { screenshotUrl } from '@/lib/screenshotUrl';
import type { DesignRecommendation, ImplementOutcome } from '@/lib/types';

interface ImplementDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  recommendation: DesignRecommendation;
  runId: string;
  status: 'idle' | 'running' | 'done' | 'error';
  outcome?: ImplementOutcome;
  errorMessage?: string;
  prOutcome?: { kind: string; prUrl?: string; reason?: string };
  onStart: () => void;
  onConfirmPr: () => void;
  confirmingPr: boolean;
}

/**
 * The Design Review "Implement" modal: triggers the real AI-generated-patch + Reviewer +
 * Verification-environment flow (Phase 4), then shows the real before/after evidence and
 * diff for a human to judge — a PR is only ever opened on an explicit "Confirm & Create
 * Pull Request" click here, never automatically.
 */
export function ImplementDialog({
  open,
  onOpenChange,
  recommendation,
  status,
  outcome,
  errorMessage,
  prOutcome,
  onStart,
  onConfirmPr,
  confirmingPr,
}: ImplementDialogProps) {
  // Radix's onOpenChange only fires on user-driven close actions (Esc, overlay click,
  // the close button) — it never fires when a parent flips the controlled `open` prop
  // from outside, which is how this dialog is opened (clicking "Implement" sets parent
  // state, there is no DialogTrigger). Starting the flow has to react to `open` itself.
  const startedForRecommendationId = useRef<string | null>(null);
  useEffect(() => {
    if (open && status === 'idle' && startedForRecommendationId.current !== recommendation.id) {
      startedForRecommendationId.current = recommendation.id;
      onStart();
    }
    if (!open) {
      startedForRecommendationId.current = null;
    }
  }, [open, status, recommendation.id, onStart]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Implement: {recommendation.title}</DialogTitle>
          <DialogDescription>{recommendation.description}</DialogDescription>
        </DialogHeader>

        {(status === 'idle' || status === 'running') && (
          <div className="flex items-center gap-2 py-8 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            Generating a real code change, running it through Reviewer&apos;s structural checks, and provisioning a
            patched instance to confirm it builds and renders. This takes a moment.
          </div>
        )}

        {status === 'error' && (
          <p className="rounded-md border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
            {errorMessage}
          </p>
        )}

        {status === 'done' && outcome && (
          <div className="space-y-4">
            {outcome.kind === 'no-code-location' && (
              <p className="text-sm text-muted-foreground">{outcome.detail}</p>
            )}
            {outcome.kind === 'patch-generation-failed' && (
              <p className="text-sm text-muted-foreground">{outcome.detail}</p>
            )}
            {outcome.kind === 'no-op' && <p className="text-sm text-muted-foreground">{outcome.detail}</p>}

            {outcome.kind === 'review-rejected' && (
              <>
                <Badge variant="destructive">Rejected by Reviewer</Badge>
                <ul className="list-inside list-disc space-y-1 text-sm text-muted-foreground">
                  {outcome.review.concerns.map((concern, index) => (
                    <li key={index}>{concern}</li>
                  ))}
                </ul>
                <DiffViewer diff={outcome.patch.diff} targetFile={outcome.patch.targetFile} />
              </>
            )}

            {outcome.kind === 'environment-error' && (
              <>
                <Badge variant="destructive">Failed to build/render</Badge>
                <p className="text-sm text-muted-foreground">{outcome.detail}</p>
                <DiffViewer diff={outcome.patch.diff} targetFile={outcome.patch.targetFile} />
              </>
            )}

            {outcome.kind === 'implemented' && (
              <>
                <Badge variant="success">Builds and renders</Badge>
                <p className="text-sm text-foreground/90">{outcome.explanation}</p>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <p className="mb-1 text-xs text-muted-foreground">Before</p>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={screenshotUrl(outcome.beforeScreenshot)}
                        alt="Before"
                        className="w-full rounded-md border border-border"
                      />
                    </div>
                    <div>
                      <p className="mb-1 text-xs text-muted-foreground">After</p>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={screenshotUrl(outcome.afterScreenshot)}
                        alt="After"
                        className="w-full rounded-md border border-border"
                      />
                    </div>
                  </div>
                  <div>
                    <p className="mb-1 text-xs text-muted-foreground">Drag to compare</p>
                    <BeforeAfterSlider
                      beforeUrl={screenshotUrl(outcome.beforeScreenshot)}
                      afterUrl={screenshotUrl(outcome.afterScreenshot)}
                    />
                  </div>
                </div>

                <DiffViewer diff={outcome.patch.diff} targetFile={outcome.patch.targetFile} />

                {prOutcome?.kind === 'pull-request' ? (
                  <p className="text-sm text-success">
                    PR opened:{' '}
                    <a href={prOutcome.prUrl} target="_blank" rel="noreferrer" className="underline">
                      {prOutcome.prUrl}
                    </a>
                  </p>
                ) : (
                  <Button onClick={onConfirmPr} disabled={confirmingPr}>
                    {confirmingPr && <Loader2 className="h-4 w-4 animate-spin" />}
                    Confirm &amp; Create Pull Request
                  </Button>
                )}
                {prOutcome?.kind === 'no-artifact' && (
                  <p className="text-xs text-muted-foreground">{prOutcome.reason}</p>
                )}
              </>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
