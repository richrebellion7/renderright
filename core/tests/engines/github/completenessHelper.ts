// Shared, reusable completeness-invariant helper (Milestone 10) — mechanically walks an
// arbitrary evidence object and confirms every primitive leaf value it contains is
// findable somewhere in a content-assembly function's rendered ContentNode[] output.
// Used by both buildPrContent.test.ts and buildIssueContent.test.ts so neither test
// hand-picks a subset of fields to check.
import { expect } from 'vitest';
import type { ContentNode } from '../../../src/engines/github/types.js';

/** Concatenates every ContentNode's textual content into one searchable string. */
export function flattenContentText(nodes: readonly ContentNode[]): string {
  return nodes
    .map((node) => {
      switch (node.type) {
        case 'heading':
          return node.text;
        case 'paragraph':
          return node.text;
        case 'list':
          return node.items.join('\n');
        case 'image':
          return `${node.altText} ${node.url}`;
        case 'codeBlock':
          return node.content;
      }
    })
    .join('\n');
}

/**
 * Recursively walks an arbitrary value and yields every primitive leaf (string, number,
 * boolean), stringified exactly as template-literal interpolation would render it.
 * undefined/null are skipped — an absent optional field has no value to represent.
 */
export function collectLeafValues(value: unknown): string[] {
  if (value === null || value === undefined) {
    return [];
  }
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return [String(value)];
  }
  if (Array.isArray(value)) {
    return value.flatMap((item) => collectLeafValues(item));
  }
  if (typeof value === 'object') {
    return Object.values(value).flatMap((item) => collectLeafValues(item));
  }
  return [];
}

/**
 * Asserts every non-empty leaf value of `evidence` is present somewhere in the rendered
 * nodes' concatenated text — the systematic, reusable completeness check every field
 * must pass, not a hand-picked subset.
 */
export function assertEveryFieldRepresented(evidence: unknown, nodes: readonly ContentNode[]): void {
  const contentText = flattenContentText(nodes);
  const leaves = collectLeafValues(evidence).filter((leaf) => leaf.length > 0);
  const missing = [...new Set(leaves.filter((leaf) => !contentText.includes(leaf)))];

  expect(missing, `Field value(s) not found anywhere in the rendered content: ${JSON.stringify(missing)}`).toEqual([]);
}
