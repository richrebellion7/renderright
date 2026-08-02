import { CheckCircle2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import type { ExecutiveSummary, GitHubOutcome } from '@/lib/types';

const LABEL_STYLES: Record<ExecutiveSummary['health']['label'], string> = {
  Excellent: 'text-success',
  Good: 'text-success',
  Fair: 'text-warning',
  'Needs Attention': 'text-destructive',
};

function githubStatusLabel(outcome?: GitHubOutcome): string {
  if (!outcome) return 'Not yet requested';
  if (outcome.kind === 'pull-request') return 'Pull Request opened';
  if (outcome.kind === 'issue') return 'Issue opened';
  return outcome.reason;
}

/** Shown right after analysis completes, before navigating to the detailed dashboard (Additional Product Requirement #10). */
export function CompletionScreen({
  executiveSummary,
  githubOutcome,
  onViewDetails,
}: {
  executiveSummary: ExecutiveSummary;
  githubOutcome?: GitHubOutcome;
  onViewDetails: () => void;
}) {
  return (
    <div className="flex min-h-[70vh] items-center justify-center">
      <Card className="w-full max-w-md">
        <CardContent className="space-y-6 pt-6 text-center">
          <CheckCircle2 className="mx-auto h-12 w-12 text-success" />
          <div>
            <h2 className="text-xl font-semibold">Analysis Complete</h2>
            <p className="mt-1 text-sm text-muted-foreground">Here&apos;s what RenderRight found.</p>
          </div>

          <div className={`text-5xl font-semibold tabular-nums ${LABEL_STYLES[executiveSummary.health.label]}`}>
            {executiveSummary.health.score}
          </div>
          <p className={`text-sm font-medium ${LABEL_STYLES[executiveSummary.health.label]}`}>
            {executiveSummary.health.label}
          </p>

          <dl className="grid grid-cols-2 gap-3 text-left text-sm">
            <div className="rounded-md border border-border p-3">
              <dt className="text-xs text-muted-foreground">Issues Detected</dt>
              <dd className="text-lg font-semibold tabular-nums">{executiveSummary.totalIssuesDetected}</dd>
            </div>
            <div className="rounded-md border border-border p-3">
              <dt className="text-xs text-muted-foreground">Verified Repairs</dt>
              <dd className="text-lg font-semibold tabular-nums text-success">{executiveSummary.verifiedCount}</dd>
            </div>
            <div className="rounded-md border border-border p-3">
              <dt className="text-xs text-muted-foreground">Design Recommendations</dt>
              <dd className="text-lg font-semibold tabular-nums">{executiveSummary.designRecommendationCount}</dd>
            </div>
            <div className="rounded-md border border-border p-3">
              <dt className="text-xs text-muted-foreground">Pull Request Status</dt>
              <dd className="text-sm font-medium">{githubStatusLabel(githubOutcome)}</dd>
            </div>
          </dl>

          <Button className="w-full" onClick={onViewDetails}>
            View Full Dashboard
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
