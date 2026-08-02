// Real Design Review Engine (v1 productization) — the first and only place in the
// entire codebase where an LLM makes a judgment call about what's wrong or worth
// changing. Everywhere else (Screenshot, Detection, Code Intelligence, Planning,
// Repair's deterministic strategies, Reviewer, Verification, GitHub), that judgment
// remains exactly as deterministic as it has been since Milestone 4. Scoped exactly
// where subjective visual/UX polish lives, not bug detection.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import type { RunCapture, VerifiedRepair } from '../../types/index.js';
import type { DesignRecommendation, DesignReviewCategory, DesignReviewSubscriber } from './types.js';
import { DESIGN_REVIEW_CATEGORIES } from './types.js';
import { createClaudeClient, loadClaudeConfig, MissingClaudeConfigError } from './claudeClient.js';

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..', '..');

const CATEGORY_LABELS: Record<DesignReviewCategory, string> = {
  spacing: 'Spacing',
  typography: 'Typography',
  hierarchy: 'Visual Hierarchy',
  consistency: 'Consistency',
  'visual-balance': 'Visual Balance',
};

/** Summarizes what's already been deterministically fixed, so recommendations don't re-flag it (Section 6). */
function alreadyFixedSummary(verifiedRepairs: readonly VerifiedRepair[]): string {
  if (verifiedRepairs.length === 0) return 'nothing in this run has been automatically fixed yet';
  return verifiedRepairs
    .map((repair) => `${repair.group.codeLocation.componentName} (${repair.group.hypothesizedRootCause})`)
    .join('; ');
}

function buildPrompt(category: DesignReviewCategory, verifiedRepairs: readonly VerifiedRepair[]): string {
  const label = CATEGORY_LABELS[category];
  return `You are an expert product design reviewer examining a web application's real, live-captured screenshots (attached). Focus EXCLUSIVELY on ${label} — do not comment on anything outside this category, and do not re-flag anything already deterministically fixed: ${alreadyFixedSummary(verifiedRepairs)}.

Think through your observations briefly in plain prose first. Then, as the very last part of your response, output a single fenced \`\`\`json code block containing a JSON array of 0-3 genuine recommendations, each shaped exactly as:
{ "title": string, "description": string, "reasoning": string, "affectedComponent": string | null, "severity": "low" | "medium" | "high" }

If you find no genuine ${label} issue worth a human's attention, output an empty array. Never fabricate an issue to fill space — this is a real design review, not a chatbot's opinion.`;
}

/** Desktop viewport only, one capture per route — enough visual context per category call without resending every capture five times. */
function pickReviewCaptures(captures: readonly RunCapture[]): RunCapture[] {
  return captures.filter((capture) => capture.viewport === 'desktop');
}

function loadImageBase64(screenshotPath: string): string {
  return readFileSync(join(REPO_ROOT, screenshotPath)).toString('base64');
}

function extractJsonArray(responseText: string): unknown[] {
  const match = /```json\s*([\s\S]*?)```/.exec(responseText);
  if (!match) return [];
  try {
    const parsed: unknown = JSON.parse(match[1]);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function toRecommendations(category: DesignReviewCategory, raw: unknown[]): DesignRecommendation[] {
  const recommendations: DesignRecommendation[] = [];
  for (const item of raw) {
    if (typeof item !== 'object' || item === null) continue;
    const record = item as Record<string, unknown>;
    if (
      typeof record.title !== 'string' ||
      typeof record.description !== 'string' ||
      typeof record.reasoning !== 'string'
    ) {
      continue;
    }
    const severity =
      record.severity === 'low' || record.severity === 'medium' || record.severity === 'high'
        ? record.severity
        : 'low';
    recommendations.push({
      id: randomUUID(),
      category,
      title: record.title,
      description: record.description,
      reasoning: record.reasoning,
      affectedComponent: typeof record.affectedComponent === 'string' ? record.affectedComponent : undefined,
      severity,
    });
  }
  return recommendations;
}

/**
 * Runs the Design Review Engine: five discrete, real Claude calls, one per category, in
 * a fixed order — never one call covering all categories at once, so the product's
 * progress reporting is genuine, not fabricated. Emits a real event (via `onEvent`)
 * before and after each category, plus real streamed reasoning deltas as they arrive
 * from the model (Additional Product Requirement #9) — never a simulated delay or fake
 * percentage. Input is the run's baseline RunCapture[] (already captured — no new
 * capture needed) and its VerifiedRepair[] (so recommendations explicitly avoid
 * re-flagging anything already fixed deterministically).
 */
export async function runDesignReview(
  captures: readonly RunCapture[],
  verifiedRepairs: readonly VerifiedRepair[],
  onEvent?: DesignReviewSubscriber,
): Promise<DesignRecommendation[]> {
  const config = loadClaudeConfig();
  const client = createClaudeClient(config);
  const reviewCaptures = pickReviewCaptures(captures);

  const imageBlocks = reviewCaptures.map((capture) => ({
    type: 'image' as const,
    source: {
      type: 'base64' as const,
      media_type: 'image/png' as const,
      data: loadImageBase64(capture.screenshotPath),
    },
  }));

  const allRecommendations: DesignRecommendation[] = [];

  for (const category of DESIGN_REVIEW_CATEGORIES) {
    onEvent?.({ category, status: 'started' });

    try {
      let accumulatedText = '';
      const stream = client.messages.stream({
        model: config.model,
        max_tokens: 1024,
        messages: [
          {
            role: 'user',
            content: [...imageBlocks, { type: 'text', text: buildPrompt(category, verifiedRepairs) }],
          },
        ],
      });

      stream.on('text', (delta) => {
        accumulatedText += delta;
        onEvent?.({ category, status: 'started', reasoningDelta: delta });
      });

      await stream.finalMessage();

      const recommendations = toRecommendations(category, extractJsonArray(accumulatedText));
      allRecommendations.push(...recommendations);
      onEvent?.({ category, status: 'completed', recommendationCount: recommendations.length });
    } catch (error) {
      onEvent?.({
        category,
        status: 'failed',
        errorMessage: error instanceof Error ? error.message : String(error),
      });
    }
  }

  return allRecommendations;
}

export { MissingClaudeConfigError };
