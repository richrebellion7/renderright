'use client';

import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, CircleDashed, Loader2, XCircle } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import type { DesignReviewCategory, DesignReviewCategoryEvent } from '@/lib/types';

const CATEGORY_ORDER: readonly DesignReviewCategory[] = [
  'spacing',
  'typography',
  'hierarchy',
  'consistency',
  'visual-balance',
];

const CATEGORY_LABELS: Record<DesignReviewCategory, string> = {
  spacing: 'Spacing',
  typography: 'Typography',
  hierarchy: 'Visual Hierarchy',
  consistency: 'Consistency',
  'visual-balance': 'Visual Balance',
};

interface CategoryState {
  status: 'pending' | 'started' | 'completed' | 'failed';
  reasoning: string;
  recommendationCount?: number;
  errorMessage?: string;
}

function initialState(): Record<DesignReviewCategory, CategoryState> {
  return Object.fromEntries(
    CATEGORY_ORDER.map((category) => [category, { status: 'pending', reasoning: '' }]),
  ) as Record<DesignReviewCategory, CategoryState>;
}

/**
 * The Design Review Progress Panel — five real, sequential Claude calls, each shown as
 * it genuinely happens (Additional Product Requirement #9). Every reasoning fragment
 * rendered here is a real streamed delta from the model; there is no simulated typing
 * animation or fabricated delay anywhere in this component.
 */
export function DesignReviewPanel({ runId, onDone }: { runId: string; onDone: () => void }) {
  const [categories, setCategories] = useState<Record<DesignReviewCategory, CategoryState>>(initialState);
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;

  useEffect(() => {
    const source = new EventSource(`/api/analyze/${runId}/design-review/stream`);

    source.addEventListener('category', (event) => {
      const data = JSON.parse((event as MessageEvent).data) as DesignReviewCategoryEvent;
      setCategories((prev) => {
        const current = prev[data.category];
        const reasoning = data.reasoningDelta ? current.reasoning + data.reasoningDelta : current.reasoning;
        return {
          ...prev,
          [data.category]: {
            status: data.status,
            reasoning,
            recommendationCount: data.recommendationCount ?? current.recommendationCount,
            errorMessage: data.errorMessage ?? current.errorMessage,
          },
        };
      });
    });

    source.addEventListener('done', () => {
      source.close();
      onDoneRef.current();
    });

    return () => source.close();
  }, [runId]);

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-base">Design Review in progress</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {CATEGORY_ORDER.map((category) => {
          const state = categories[category];
          return (
            <div key={category} className="space-y-1.5">
              <div className="flex items-center gap-2 text-sm font-medium">
                {state.status === 'pending' && <CircleDashed className="h-4 w-4 text-muted-foreground" />}
                {state.status === 'started' && <Loader2 className="h-4 w-4 animate-spin text-primary" />}
                {state.status === 'completed' && <CheckCircle2 className="h-4 w-4 text-success" />}
                {state.status === 'failed' && <XCircle className="h-4 w-4 text-destructive" />}
                <span>{CATEGORY_LABELS[category]}</span>
                {state.status === 'completed' && (
                  <span className="text-xs font-normal text-muted-foreground">
                    {state.recommendationCount} recommendation{state.recommendationCount === 1 ? '' : 's'}
                  </span>
                )}
              </div>
              {state.status === 'started' && state.reasoning && (
                <p className="max-h-24 overflow-y-auto whitespace-pre-wrap rounded-md bg-muted/50 p-2 text-xs text-muted-foreground">
                  {state.reasoning}
                </p>
              )}
              {state.status === 'failed' && state.errorMessage && (
                <p className="text-xs text-destructive">{state.errorMessage}</p>
              )}
            </div>
          );
        })}
      </CardContent>
    </Card>
  );
}
