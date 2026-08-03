'use client';

import { use, useState } from 'react';
import Link from 'next/link';
import useSWR from 'swr';
import { Loader2 } from 'lucide-react';
import { TopBar } from '@/components/TopBar';
import { CompletionScreen } from '@/components/CompletionScreen';
import { ExecutiveSummaryCard } from '@/components/ExecutiveSummaryCard';
import { MandatoryFixCard } from '@/components/MandatoryFixCard';
import { EngineeringTimeline } from '@/components/EngineeringTimeline';
import { DesignReviewPanel } from '@/components/DesignReviewPanel';
import { DesignRecommendationCard } from '@/components/DesignRecommendationCard';
import { ImplementDialog } from '@/components/ImplementDialog';
import { Button } from '@/components/ui/button';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import type { AiSettingsStatus, DesignRecommendation, RunRecord } from '@/lib/types';

const fetcher = (url: string) => fetch(url).then((res) => res.json());

export default function ResultsPage({ params }: { params: Promise<{ runId: string }> }) {
  const { runId } = use(params);
  const [showDetails, setShowDetails] = useState(false);
  const [creatingPr, setCreatingPr] = useState(false);
  const [startingDesignReview, setStartingDesignReview] = useState(false);
  const [implementDialogRecommendation, setImplementDialogRecommendation] = useState<DesignRecommendation | null>(null);
  const [confirmingPr, setConfirmingPr] = useState(false);

  const { data: record, mutate } = useSWR<RunRecord>(`/api/analyze/${runId}/result`, fetcher);
  const { data: aiStatus } = useSWR<AiSettingsStatus>('/api/settings/ai', fetcher);

  async function handleCreatePr() {
    setCreatingPr(true);
    try {
      await fetch(`/api/analyze/${runId}/pr`, { method: 'POST' });
      await mutate();
    } finally {
      setCreatingPr(false);
    }
  }

  async function handleStartDesignReview() {
    setStartingDesignReview(true);
    try {
      await fetch(`/api/analyze/${runId}/design-review`, { method: 'POST' });
      await mutate();
    } finally {
      setStartingDesignReview(false);
    }
  }

  function handleImplement(recommendation: DesignRecommendation) {
    setImplementDialogRecommendation(recommendation);
  }

  async function handleStartImplement() {
    if (!implementDialogRecommendation) return;
    await fetch(`/api/analyze/${runId}/design-review/${implementDialogRecommendation.id}/implement`, {
      method: 'POST',
    });
    await mutate();
  }

  async function handleConfirmImplementPr() {
    if (!implementDialogRecommendation) return;
    setConfirmingPr(true);
    try {
      await fetch(`/api/analyze/${runId}/design-review/${implementDialogRecommendation.id}/confirm-pr`, {
        method: 'POST',
      });
      await mutate();
    } finally {
      setConfirmingPr(false);
    }
  }

  if (!record) {
    return (
      <div className="min-h-screen">
        <TopBar />
        <main className="container flex min-h-[70vh] items-center justify-center">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </main>
      </div>
    );
  }

  if (!record.executiveSummary) {
    return (
      <div className="min-h-screen">
        <TopBar />
        <main className="container max-w-2xl py-16 text-center text-sm text-muted-foreground">
          This run hasn&apos;t finished analysis yet.{' '}
          <Link href={`/analyze/${runId}`} className="text-primary underline">
            View its live Engineering Timeline
          </Link>
          .
        </main>
      </div>
    );
  }

  if (!showDetails) {
    return (
      <div className="min-h-screen">
        <TopBar />
        <main className="container py-10">
          <CompletionScreen
            executiveSummary={record.executiveSummary}
            githubOutcome={record.summary?.githubOutcome}
            onViewDetails={() => setShowDetails(true)}
          />
        </main>
      </div>
    );
  }

  const githubOutcome = record.summary?.githubOutcome;

  return (
    <div className="min-h-screen">
      <TopBar />
      <main className="container max-w-4xl space-y-6 py-10">
        <div className="flex items-center justify-between">
          <h1 className="text-xl font-semibold tracking-tight">Results — {record.repositoryName}</h1>
          {record.verifiedRepairs.length > 0 && (
            <Button onClick={handleCreatePr} disabled={creatingPr || githubOutcome?.kind === 'pull-request'}>
              {creatingPr && <Loader2 className="h-4 w-4 animate-spin" />}
              {githubOutcome?.kind === 'pull-request' ? 'Pull Request Created' : 'Create Pull Request'}
            </Button>
          )}
        </div>

        {githubOutcome?.kind === 'pull-request' && (
          <p className="text-sm text-success">
            PR opened:{' '}
            <a href={githubOutcome.prUrl} target="_blank" rel="noreferrer" className="underline">
              {githubOutcome.prUrl}
            </a>
          </p>
        )}
        {githubOutcome?.kind === 'no-artifact' && githubOutcome.reason.includes('incomplete') && (
          <p className="text-xs text-muted-foreground">{githubOutcome.reason}</p>
        )}

        <Tabs defaultValue="results">
          <TabsList>
            <TabsTrigger value="results">Results</TabsTrigger>
            <TabsTrigger value="design-review">Design Review</TabsTrigger>
            <TabsTrigger value="timeline">Engineering Timeline</TabsTrigger>
          </TabsList>
          <TabsContent value="results" className="space-y-6">
            <ExecutiveSummaryCard summary={record.executiveSummary} />

            <div>
              <h2 className="mb-3 text-sm font-medium text-muted-foreground">
                Mandatory Fixes ({record.verifiedRepairs.length})
              </h2>
              <div className="space-y-4">
                {record.verifiedRepairs.map((repair) => (
                  <MandatoryFixCard key={repair.group.id} repair={repair} />
                ))}
                {record.verifiedRepairs.length === 0 && (
                  <p className="text-sm text-muted-foreground">No repairs were automatically verified this run.</p>
                )}
              </div>
            </div>
          </TabsContent>
          <TabsContent value="design-review" className="space-y-4">
            {record.designReviewStatus === 'not-started' && (
              <div className="rounded-lg border border-border p-6 text-center">
                <p className="mb-3 text-sm text-muted-foreground">
                  Get expert subjective feedback on spacing, typography, hierarchy, consistency, and visual balance —
                  five real, category-scoped reviews from your configured AI provider, grounded in this run&apos;s
                  actual screenshots.
                </p>
                {aiStatus && !aiStatus.configured ? (
                  <p className="text-sm text-muted-foreground">
                    No AI provider has been configured.{' '}
                    <Link href="/settings" className="text-primary underline">
                      Connect one in Settings
                    </Link>{' '}
                    to use Design Review — everything else in RenderRight works without it.
                  </p>
                ) : (
                  <Button onClick={handleStartDesignReview} disabled={startingDesignReview}>
                    {startingDesignReview && <Loader2 className="h-4 w-4 animate-spin" />}
                    Run Design Review
                  </Button>
                )}
              </div>
            )}
            {record.designReviewStatus === 'running' && (
              <DesignReviewPanel runId={runId} onDone={() => mutate()} />
            )}
            {record.designReviewStatus === 'complete' && (
              <>
                {record.designReviewError && (
                  <p className="rounded-md border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
                    {record.designReviewError}
                  </p>
                )}
                {record.designRecommendations.length === 0 && !record.designReviewError && (
                  <p className="text-sm text-muted-foreground">
                    No design recommendations were raised for this run.
                  </p>
                )}
                <div className="space-y-4">
                  {record.designRecommendations.map((recommendation) => (
                    <DesignRecommendationCard
                      key={recommendation.id}
                      recommendation={recommendation}
                      onImplement={handleImplement}
                    />
                  ))}
                </div>
              </>
            )}
          </TabsContent>
          <TabsContent value="timeline">
            <EngineeringTimeline transitions={record.transitions} />
          </TabsContent>
        </Tabs>

        {implementDialogRecommendation && (
          <ImplementDialog
            open={implementDialogRecommendation !== null}
            onOpenChange={(open) => {
              if (!open) setImplementDialogRecommendation(null);
            }}
            recommendation={implementDialogRecommendation}
            runId={runId}
            status={record.implementResults?.[implementDialogRecommendation.id]?.status ?? 'idle'}
            outcome={record.implementResults?.[implementDialogRecommendation.id]?.outcome}
            errorMessage={record.implementResults?.[implementDialogRecommendation.id]?.errorMessage}
            prOutcome={record.implementResults?.[implementDialogRecommendation.id]?.prOutcome}
            onStart={handleStartImplement}
            onConfirmPr={handleConfirmImplementPr}
            confirmingPr={confirmingPr}
          />
        )}
      </main>
    </div>
  );
}
