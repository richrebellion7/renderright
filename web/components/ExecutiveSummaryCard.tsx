import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import type { ExecutiveSummary } from '@/lib/types';

const LABEL_STYLES: Record<ExecutiveSummary['health']['label'], string> = {
  Excellent: 'text-success',
  Good: 'text-success',
  Fair: 'text-warning',
  'Needs Attention': 'text-destructive',
};

/** Deterministically templated — no AI anywhere in this card (Additional Product Requirement #1). */
export function ExecutiveSummaryCard({ summary }: { summary: ExecutiveSummary }) {
  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle>Executive Summary</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex items-center gap-4">
          <div className={`text-4xl font-semibold tabular-nums ${LABEL_STYLES[summary.health.label]}`}>
            {summary.health.score}
          </div>
          <div>
            <Badge variant="outline" className={LABEL_STYLES[summary.health.label]}>
              {summary.health.label}
            </Badge>
            <p className="mt-1 text-xs text-muted-foreground">Overall UI Health Score</p>
          </div>
        </div>
        <p className="text-sm text-foreground/90">{summary.summarySentence}</p>
        <div className="grid grid-cols-3 gap-3 pt-2 text-center">
          <div className="rounded-md border border-border p-3">
            <div className="text-xl font-semibold tabular-nums">{summary.totalIssuesDetected}</div>
            <div className="text-xs text-muted-foreground">Issues Detected</div>
          </div>
          <div className="rounded-md border border-border p-3">
            <div className="text-xl font-semibold tabular-nums text-success">{summary.verifiedCount}</div>
            <div className="text-xs text-muted-foreground">Verified Repairs</div>
          </div>
          <div className="rounded-md border border-border p-3">
            <div className="text-xl font-semibold tabular-nums">{summary.designRecommendationCount}</div>
            <div className="text-xs text-muted-foreground">Design Recommendations</div>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
