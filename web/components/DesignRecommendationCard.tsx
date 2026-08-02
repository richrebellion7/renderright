'use client';

import { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import type { DesignRecommendation } from '@/lib/types';

const SEVERITY_VARIANT: Record<DesignRecommendation['severity'], 'default' | 'warning' | 'destructive'> = {
  low: 'default',
  medium: 'warning',
  high: 'destructive',
};

const CATEGORY_LABELS: Record<DesignRecommendation['category'], string> = {
  spacing: 'Spacing',
  typography: 'Typography',
  hierarchy: 'Visual Hierarchy',
  consistency: 'Consistency',
  'visual-balance': 'Visual Balance',
};

/**
 * One card per DesignRecommendation — always clearly marked as a subjective opinion,
 * never a detected bug (Section 6). "Implement" hands off to Phase 4's AI-generated
 * repair flow; it is never automatic and never conflated with the deterministic
 * Mandatory Fixes above it on the Results page.
 */
export function DesignRecommendationCard({
  recommendation,
  onImplement,
}: {
  recommendation: DesignRecommendation;
  onImplement: (recommendation: DesignRecommendation) => void;
}) {
  const [reasoningOpen, setReasoningOpen] = useState(false);
  const [implementing, setImplementing] = useState(false);

  async function handleImplement() {
    setImplementing(true);
    try {
      onImplement(recommendation);
    } finally {
      setImplementing(false);
    }
  }

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between gap-2">
          <CardTitle className="text-base">{recommendation.title}</CardTitle>
          <div className="flex items-center gap-2">
            <Badge variant="outline">{CATEGORY_LABELS[recommendation.category]}</Badge>
            <Badge variant={SEVERITY_VARIANT[recommendation.severity]}>{recommendation.severity}</Badge>
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
          Recommendation, not a bug
        </p>
        <p className="text-sm text-foreground/90">{recommendation.description}</p>
        {recommendation.affectedComponent && (
          <p className="text-xs text-muted-foreground">Affects: {recommendation.affectedComponent}</p>
        )}

        <div>
          <Button variant="ghost" size="sm" className="px-2" onClick={() => setReasoningOpen((prev) => !prev)}>
            {reasoningOpen ? 'Hide reasoning' : 'Why this matters'}
          </Button>
          {reasoningOpen && <p className="mt-1 text-sm text-foreground/80">{recommendation.reasoning}</p>}
        </div>

        <div className="flex gap-2 pt-1">
          <Button size="sm" onClick={handleImplement} disabled={implementing}>
            {implementing && <Loader2 className="h-4 w-4 animate-spin" />}
            Implement
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
