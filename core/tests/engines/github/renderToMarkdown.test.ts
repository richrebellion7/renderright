import { describe, expect, it } from 'vitest';
import { renderToMarkdown } from '../../../src/engines/github/rendering/renderToMarkdown.js';
import type { ContentNode } from '../../../src/engines/github/types.js';

describe('renderToMarkdown', () => {
  it('renders a heading as "#" repeated by level, followed by the text', () => {
    const nodes: ContentNode[] = [{ type: 'heading', level: 2, text: 'Repair' }];
    expect(renderToMarkdown(nodes)).toBe('## Repair');
  });

  it('renders every heading level correctly', () => {
    expect(renderToMarkdown([{ type: 'heading', level: 1, text: 'Title' }])).toBe('# Title');
    expect(renderToMarkdown([{ type: 'heading', level: 3, text: 'Sub' }])).toBe('### Sub');
  });

  it('renders a paragraph as its own line, unmodified', () => {
    const nodes: ContentNode[] = [{ type: 'paragraph', text: 'This is a factual statement.' }];
    expect(renderToMarkdown(nodes)).toBe('This is a factual statement.');
  });

  it('renders a list as "-"-prefixed lines, one per item', () => {
    const nodes: ContentNode[] = [{ type: 'list', items: ['first', 'second', 'third'] }];
    expect(renderToMarkdown(nodes)).toBe('- first\n- second\n- third');
  });

  it('renders an image as ![altText](url)', () => {
    const nodes: ContentNode[] = [{ type: 'image', altText: 'Before: ProductCard', url: 'core/screenshots/before.png' }];
    expect(renderToMarkdown(nodes)).toBe('![Before: ProductCard](core/screenshots/before.png)');
  });

  it('renders a codeBlock as a fenced block carrying the given language', () => {
    const nodes: ContentNode[] = [{ type: 'codeBlock', language: 'diff', content: '--- a/x\n+++ b/x' }];
    expect(renderToMarkdown(nodes)).toBe('```diff\n--- a/x\n+++ b/x\n```');
  });

  it('joins multiple nodes with a blank line between them', () => {
    const nodes: ContentNode[] = [
      { type: 'heading', level: 2, text: 'A' },
      { type: 'paragraph', text: 'B' },
      { type: 'list', items: ['C'] },
    ];
    expect(renderToMarkdown(nodes)).toBe('## A\n\nB\n\n- C');
  });

  it('returns an empty string for an empty node list', () => {
    expect(renderToMarkdown([])).toBe('');
  });
});
