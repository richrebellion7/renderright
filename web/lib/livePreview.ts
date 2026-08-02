// Derives the Live Preview panel's current frame (Additional Product Requirement #2)
// purely from real transitions already streamed — the currently captured screenshot,
// detector bounding boxes during Detection, and the before/after pair for the most
// recently verified repair. Never a simulated visual: every value here is read directly
// from a real transition payload (Screenshot's real captures, Detection's real
// DetectedIssue[] with each element's real boundingRect, Verification's real
// before/afterScreenshot paths).
import { screenshotUrl } from './screenshotUrl';
import type { TransitionLogEntry } from './types';

const VIEWPORT_DIMENSIONS: Record<string, { width: number; height: number }> = {
  mobile: { width: 390, height: 844 },
  desktop: { width: 1440, height: 900 },
};

interface CapturedElement {
  selector: string;
  boundingRect: { x: number; y: number; width: number; height: number };
}
interface CaptureLike {
  route: string;
  viewport: string;
  screenshotPath: string;
  elements: CapturedElement[];
}
interface IssueLike {
  id: string;
  type: string;
  route: string;
  viewport: string;
  elementSelector: string;
}

export interface PreviewBox {
  issueId: string;
  issueType: string;
  /** All four values are percentages of the viewport's known dimensions, ready for direct CSS positioning. */
  leftPct: number;
  topPct: number;
  widthPct: number;
  heightPct: number;
}

export interface PreviewScreenshot {
  route: string;
  viewport: string;
  url: string;
  boxes: PreviewBox[];
}

export type LivePreviewFrame =
  | { kind: 'captures'; label: string; screenshots: PreviewScreenshot[] }
  | { kind: 'verification'; label: string; before: string; after: string };

export function deriveLivePreview(transitions: readonly TransitionLogEntry[]): LivePreviewFrame | undefined {
  let lastVerification: TransitionLogEntry | undefined;
  let lastDetection: TransitionLogEntry | undefined;
  let lastCapture: TransitionLogEntry | undefined;

  for (let i = transitions.length - 1; i >= 0; i -= 1) {
    const entry = transitions[i];
    if (entry.event === 'VERIFICATION_PASSED' && !lastVerification) lastVerification = entry;
    if (entry.event === 'CAPTURE_COMPLETE' && !lastCapture) lastCapture = entry;
    if (entry.event === 'DETECTION_COMPLETE' && !lastDetection) lastDetection = entry;
    if (lastVerification) break;
  }

  if (lastVerification) {
    const payload = lastVerification.payload as {
      groupId: string;
      verificationResult: { beforeScreenshot: string; afterScreenshot: string };
    };
    return {
      kind: 'verification',
      label: `Verified: ${payload.groupId}`,
      before: screenshotUrl(payload.verificationResult.beforeScreenshot),
      after: screenshotUrl(payload.verificationResult.afterScreenshot),
    };
  }

  if (!lastCapture) return undefined;

  const capturePayload = lastCapture.payload as { captures: CaptureLike[] };
  const issuesPayload = lastDetection?.payload as { issues: IssueLike[] } | undefined;

  const screenshots: PreviewScreenshot[] = capturePayload.captures.map((capture) => {
    const dimensions = VIEWPORT_DIMENSIONS[capture.viewport] ?? { width: 1440, height: 900 };
    const issuesForCapture = (issuesPayload?.issues ?? []).filter(
      (issue) => issue.route === capture.route && issue.viewport === capture.viewport,
    );
    const boxes: PreviewBox[] = issuesForCapture.flatMap((issue) => {
      const element = capture.elements.find((el) => el.selector === issue.elementSelector);
      if (!element) return [];
      const rect = element.boundingRect;
      return [
        {
          issueId: issue.id,
          issueType: issue.type,
          leftPct: (rect.x / dimensions.width) * 100,
          topPct: (rect.y / dimensions.height) * 100,
          widthPct: (rect.width / dimensions.width) * 100,
          heightPct: (rect.height / dimensions.height) * 100,
        },
      ];
    });
    return { route: capture.route, viewport: capture.viewport, url: screenshotUrl(capture.screenshotPath), boxes };
  });

  return {
    kind: 'captures',
    label: issuesPayload ? 'Detection results' : 'Captured baseline',
    screenshots,
  };
}
