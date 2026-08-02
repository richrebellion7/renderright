'use client';

import { useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { BeforeAfterSlider } from '@/components/BeforeAfterSlider';
import { DiffViewer } from '@/components/DiffViewer';
import { screenshotUrl } from '@/lib/screenshotUrl';
import { buildFixExplanation } from '@/lib/explainFix';
import type { VerifiedRepair } from '@/lib/types';

/** One card per VerifiedRepair — before/after screenshots + slider, reasoning, code location, confidence, and the full deterministic "Explain this Fix" reasoning chain (Additional Product Requirement #8). */
export function MandatoryFixCard({ repair }: { repair: VerifiedRepair }) {
  const [explainOpen, setExplainOpen] = useState(false);
  const primaryDetectorType = repair.verification.perObservationResults[0]?.detectorType ?? 'visual issue';
  const explanation = buildFixExplanation(repair);

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between">
          <CardTitle className="text-base">
            {primaryDetectorType} · {repair.group.codeLocation.componentName}
          </CardTitle>
          <Badge variant="success">Verified</Badge>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-sm text-foreground/90">{repair.group.hypothesizedRootCause}</p>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="grid grid-cols-2 gap-2">
            <div>
              <p className="mb-1 text-xs text-muted-foreground">Before</p>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={screenshotUrl(repair.verification.beforeScreenshot)}
                alt="Before"
                className="w-full rounded-md border border-border"
              />
            </div>
            <div>
              <p className="mb-1 text-xs text-muted-foreground">After</p>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={screenshotUrl(repair.verification.afterScreenshot)}
                alt="After"
                className="w-full rounded-md border border-border"
              />
            </div>
          </div>
          <div>
            <p className="mb-1 text-xs text-muted-foreground">Drag to compare</p>
            <BeforeAfterSlider
              beforeUrl={screenshotUrl(repair.verification.beforeScreenshot)}
              afterUrl={screenshotUrl(repair.verification.afterScreenshot)}
            />
          </div>
        </div>

        <div className="flex flex-wrap gap-4 text-xs text-muted-foreground">
          <span>Strategy: {repair.patch.strategy}</span>
          <span>Confidence: {repair.patch.confidence}</span>
          <span>Target: {repair.patch.targetFile}</span>
        </div>

        <DiffViewer diff={repair.patch.diff} targetFile={repair.patch.targetFile} />

        <div>
          <Button variant="ghost" size="sm" onClick={() => setExplainOpen((prev) => !prev)} className="gap-1.5 px-2">
            {explainOpen ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
            Explain this Fix
          </Button>
          {explainOpen && (
            <ol className="mt-2 space-y-3 border-l-2 border-border pl-4">
              {explanation.map((step) => (
                <li key={step.stage}>
                  <p className="text-sm font-medium">{step.stage}</p>
                  <p className="text-sm text-foreground/80">{step.summary}</p>
                  {step.details.length > 0 && (
                    <ul className="mt-1 list-inside list-disc space-y-0.5 text-xs text-muted-foreground">
                      {step.details.map((detail, index) => (
                        <li key={index}>{detail}</li>
                      ))}
                    </ul>
                  )}
                </li>
              ))}
            </ol>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
