'use client';

import { use, useEffect, useState } from 'react';
import Link from 'next/link';
import useSWR from 'swr';
import { Loader2 } from 'lucide-react';
import { TopBar } from '@/components/TopBar';
import { EngineeringTimeline } from '@/components/EngineeringTimeline';
import { PipelineGraph } from '@/components/PipelineGraph';
import { LivePreviewPanel } from '@/components/LivePreviewPanel';
import { Button } from '@/components/ui/button';
import type { RunRecord, TransitionLogEntry } from '@/lib/types';

const fetcher = (url: string) => fetch(url).then((res) => res.json());

export default function AnalysisPage({ params }: { params: Promise<{ runId: string }> }) {
  const { runId } = use(params);
  const [transitions, setTransitions] = useState<TransitionLogEntry[]>([]);
  const [streamDone, setStreamDone] = useState(false);

  const { data: record, mutate } = useSWR<RunRecord>(streamDone ? `/api/analyze/${runId}/result` : null, fetcher, {
    refreshInterval: 0,
  });

  useEffect(() => {
    const source = new EventSource(`/api/analyze/${runId}/stream`);
    source.addEventListener('transition', (event) => {
      const entry = JSON.parse((event as MessageEvent).data) as TransitionLogEntry;
      setTransitions((prev) => [...prev, entry]);
    });
    source.addEventListener('done', () => {
      setStreamDone(true);
      source.close();
      void mutate();
    });
    source.onerror = () => {
      source.close();
    };
    return () => source.close();
  }, [runId, mutate]);

  const isRunning = !streamDone;
  const displayTransitions = record?.transitions.length ? record.transitions : transitions;

  return (
    <div className="min-h-screen">
      <TopBar />
      <main className="container max-w-5xl space-y-6 py-10">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-xl font-semibold tracking-tight">Analysis Run</h1>
            <p className="font-mono text-xs text-muted-foreground">{runId}</p>
          </div>
          {isRunning ? (
            <span className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" /> Running…
            </span>
          ) : (
            <Button asChild>
              <Link href={`/analyze/${runId}/results`}>View Results</Link>
            </Button>
          )}
        </div>

        <PipelineGraph transitions={displayTransitions} />

        <div className="grid gap-6 lg:grid-cols-3">
          <div className="lg:col-span-2">
            <h2 className="mb-3 text-sm font-medium text-muted-foreground">Engineering Timeline</h2>
            <EngineeringTimeline transitions={displayTransitions} />
          </div>
          <div>
            <LivePreviewPanel transitions={displayTransitions} />
          </div>
        </div>
      </main>
    </div>
  );
}
