'use client';

import { AlertTriangle, CheckCircle2, Eye, GitBranch, Layers } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import type { RepositorySummary } from '@/lib/types';

const TIER_COPY: Record<RepositorySummary['capabilityTier'], { label: string; summary: string }> = {
  'full-analysis': {
    label: 'Full Analysis & Auto-Repair',
    summary: 'Detection, source-level repair, review, and verification all run for real against this repository.',
  },
  'visual-detection-only': {
    label: 'Visual Detection Only',
    summary: 'Screenshot and Detection run for real; source-level repair is honestly disabled for this repository.',
  },
};

/** The selected-project display card for Local Development mode's project picker (Part
 * 1, v5 handoff) — purely informational; selection itself happens via the native OS
 * folder dialog, never inside this card. */
export function RepositoryCard({ repository }: { repository: RepositorySummary }) {
  const tier = TIER_COPY[repository.capabilityTier];
  const isFullAnalysis = repository.capabilityTier === 'full-analysis';

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex items-start justify-between gap-2">
          <CardTitle className="text-base">{repository.name}</CardTitle>
          <Badge variant={isFullAnalysis ? 'success' : 'secondary'} className="flex shrink-0 items-center gap-1">
            {isFullAnalysis ? <CheckCircle2 className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
            {tier.label}
          </Badge>
        </div>
      </CardHeader>
      <CardContent className="space-y-2">
        {repository.isGitRepository ? (
          <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <GitBranch className="h-3.5 w-3.5" />
            {repository.currentBranch}
          </p>
        ) : (
          <p className="flex items-center gap-1.5 text-xs text-warning">
            <AlertTriangle className="h-3.5 w-3.5" />
            Not a Git repository — pull request creation will be unavailable.
          </p>
        )}
        {repository.framework && (
          <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <Layers className="h-3.5 w-3.5" />
            {repository.framework}
          </p>
        )}
        <p className="truncate text-xs text-muted-foreground" title={repository.path}>
          {repository.path}
        </p>
        <p className="text-sm text-foreground/80">{tier.summary}</p>
        <p className="flex items-center gap-1.5 pt-1 text-xs font-medium text-success">
          <CheckCircle2 className="h-3.5 w-3.5" />
          Ready for analysis
        </p>
      </CardContent>
    </Card>
  );
}
