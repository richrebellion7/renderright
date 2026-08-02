// The second and last real AI call in the whole pipeline (v1 productization, Phase 4):
// turning one subjective DesignRecommendation into an actual code change. Design
// Review's five category calls only ever produce an *opinion*; this is the distinct
// step where a model is asked to *write code* — scoped to exactly one already-reviewed
// recommendation the user explicitly clicked "Implement" on, never invoked
// automatically for every recommendation a run produces.
import type { DesignRecommendation } from './types.js';
import { createClaudeClient, loadClaudeConfig } from './claudeClient.js';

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
 * Asks Claude to rewrite one file's content to address one DesignRecommendation.
 * Returns the model's proposed new file content, or null if the response didn't
 * contain a parseable code block (a real, honestly-reported failure — never a
 * fabricated fallback edit).
 */
export async function generatePatchContent(
  recommendation: DesignRecommendation,
  filePath: string,
  currentContent: string,
): Promise<string | null> {
  const config = loadClaudeConfig();
  const client = createClaudeClient(config);

  const message = await client.messages.create({
    model: config.model,
    max_tokens: 4096,
    messages: [{ role: 'user', content: buildPrompt(recommendation, filePath, currentContent) }],
  });

  const textBlock = message.content.find((block) => block.type === 'text');
  if (!textBlock || textBlock.type !== 'text') return null;

  return extractFencedContent(textBlock.text);
}
