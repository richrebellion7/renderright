'use client';

import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { deriveLivePreview } from '@/lib/livePreview';
import type { TransitionLogEntry } from '@/lib/types';

/** Real pipeline artifacts only — never a simulated visual (Additional Product Requirement #2). */
export function LivePreviewPanel({ transitions }: { transitions: TransitionLogEntry[] }) {
  const frame = deriveLivePreview(transitions);

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-sm font-medium text-muted-foreground">Live Preview</CardTitle>
      </CardHeader>
      <CardContent>
        {!frame && <p className="text-sm text-muted-foreground">Waiting for the first capture…</p>}

        {frame?.kind === 'verification' && (
          <div className="space-y-2">
            <p className="text-xs font-medium text-success">{frame.label}</p>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <p className="mb-1 text-xs text-muted-foreground">Before</p>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={frame.before} alt="Before" className="w-full rounded-md border border-border" />
              </div>
              <div>
                <p className="mb-1 text-xs text-muted-foreground">After</p>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={frame.after} alt="After" className="w-full rounded-md border border-border" />
              </div>
            </div>
          </div>
        )}

        {frame?.kind === 'captures' && (
          <div className="space-y-3">
            <p className="text-xs text-muted-foreground">{frame.label}</p>
            <div className="grid grid-cols-2 gap-3">
              {frame.screenshots.slice(0, 2).map((screenshot) => (
                <div key={`${screenshot.route}-${screenshot.viewport}`} className="relative">
                  <p className="mb-1 text-xs text-muted-foreground">
                    {screenshot.route} · {screenshot.viewport}
                  </p>
                  <div className="relative overflow-hidden rounded-md border border-border">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={screenshot.url} alt={`${screenshot.route} ${screenshot.viewport}`} className="w-full" />
                    {screenshot.boxes.map((box) => (
                      <div
                        key={box.issueId}
                        className="absolute border-2 border-destructive bg-destructive/10"
                        style={{
                          left: `${box.leftPct}%`,
                          top: `${box.topPct}%`,
                          width: `${box.widthPct}%`,
                          height: `${box.heightPct}%`,
                        }}
                        title={box.issueType}
                      />
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
