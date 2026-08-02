'use client';

import useSWR from 'swr';
import Link from 'next/link';
import { Loader2 } from 'lucide-react';
import { TopBar } from '@/components/TopBar';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import type { RunRecord } from '@/lib/types';

const fetcher = (url: string) => fetch(url).then((res) => res.json());

const STATUS_VARIANT: Record<RunRecord['status'], 'success' | 'destructive' | 'secondary'> = {
  complete: 'success',
  error: 'destructive',
  running: 'secondary',
};

const HEALTH_LABEL_STYLES: Record<string, string> = {
  Excellent: 'text-success',
  Good: 'text-success',
  Fair: 'text-warning',
  'Needs Attention': 'text-destructive',
};

/**
 * Previous Runs page (Additional Product Requirement #7): every past analysis, read
 * directly from its persisted JSON file — reopening one replays its real Engineering
 * Timeline and revisits all of its evidence via /analyze/[runId] without rerunning
 * anything (that route already falls back to the persisted record once its live SSE
 * subscription reports done, which happens immediately for a run no longer in the
 * in-memory registry).
 */
export default function PreviousRunsPage() {
  const { data: runs } = useSWR<RunRecord[]>('/api/runs', fetcher);

  return (
    <div className="min-h-screen">
      <TopBar />
      <main className="container max-w-4xl space-y-6 py-10">
        <h1 className="text-xl font-semibold tracking-tight">Previous Runs</h1>

        {!runs && (
          <div className="flex justify-center py-16">
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
          </div>
        )}

        {runs && runs.length === 0 && (
          <p className="text-sm text-muted-foreground">
            No analyses have been run yet.{' '}
            <Link href="/" className="text-primary underline">
              Start one
            </Link>
            .
          </p>
        )}

        <div className="space-y-3">
          {runs?.map((run) => {
            const href = run.status === 'running' ? `/analyze/${run.runId}` : `/analyze/${run.runId}/results`;
            return (
              <Link key={run.runId} href={href}>
                <Card className="transition-colors hover:border-primary/40">
                  <CardHeader className="pb-3">
                    <div className="flex items-center justify-between gap-4">
                      <CardTitle className="text-base">{run.repositoryName}</CardTitle>
                      <Badge variant={STATUS_VARIANT[run.status]}>{run.status}</Badge>
                    </div>
                  </CardHeader>
                  <CardContent className="flex items-center justify-between gap-4 pt-0">
                    <div className="space-y-1 text-xs text-muted-foreground">
                      <p>{new Date(run.createdAt).toLocaleString()}</p>
                      <p className="font-mono">{run.targetUrl}</p>
                    </div>
                    {run.executiveSummary && (
                      <div className="text-right">
                        <div
                          className={`text-2xl font-semibold tabular-nums ${HEALTH_LABEL_STYLES[run.executiveSummary.health.label] ?? ''}`}
                        >
                          {run.executiveSummary.health.score}
                        </div>
                        <p className="text-xs text-muted-foreground">{run.executiveSummary.health.label}</p>
                      </div>
                    )}
                  </CardContent>
                </Card>
              </Link>
            );
          })}
        </div>
      </main>
    </div>
  );
}
