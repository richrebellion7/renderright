// The second and last real AI call in the whole pipeline: turning one subjective
// DesignRecommendation into an actual code change. Design Review's five category calls
// only ever produce an *opinion*; this is the distinct step where a model is asked to
// *write code* — scoped to exactly one already-reviewed recommendation the user
// explicitly clicked "Implement" on, never invoked automatically for every
// recommendation a run produces. Provider-agnostic since v2 (BYOK).
import type { DesignRecommendation } from './types.js';
import type { AiProvider } from './providers/types.js';

function extractFencedContent(responseText: string): string | null {
  const match = /```(?:tsx?|jsx?)?\r?\n([\s\S]*?)```/.exec(responseText);
  return match ? match[1] : null;
}

function buildPrompt(recommendation: DesignRecommendation, filePath: string, currentContent: string): string {
  return `You are an expert React/TypeScript/Tailwind engineer implementing a specific, already-approved design recommendation in a real codebase.

Recommendation: "${recommendation.title}"
Description: ${recommendation.description}
Reasoning: ${recommendation.reasoning}

The affected file is ${filePath}. Its current, complete content is:

\`\`\`tsx
${currentContent}
\`\`\`

Make the minimal, surgical change needed to address the recommendation above. Preserve every other line, all existing behavior, imports, and formatting exactly as-is except where the change requires otherwise. Do not refactor unrelated code.

Respond with ONLY the complete, new file content in a single fenced \`\`\`tsx code block — no prose before or after, no explanation, just the full new file.`;
}

/**
 * Asks the configured provider to rewrite one file's content to address one
 * DesignRecommendation. Returns the model's proposed new file content, or null if the
 * response didn't contain a parseable code block (a real, honestly-reported failure —
 * never a fabricated fallback edit).
 */
export async function generatePatchContent(
  recommendation: DesignRecommendation,
  filePath: string,
  currentContent: string,
  provider: AiProvider,
): Promise<string | null> {
  const responseText = await provider.generateText({
    prompt: buildPrompt(recommendation, filePath, currentContent),
    images: [],
    maxTokens: 4096,
  });

  return extractFencedContent(responseText);
}
