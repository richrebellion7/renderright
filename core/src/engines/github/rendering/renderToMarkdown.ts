// Pure, mechanical ContentNode[] -> Markdown string translation. No evidence-
// interpretation logic of any kind — this function could be replaced by a renderer for
// any other markup (a different platform, plain text) without touching any
// evidence-assembly logic in contentAssembly/. ReportContent.title is deliberately NOT
// rendered here: GitHub's PR/Issue title is a distinct field from the body, so callers
// (createPullRequest.ts, createIssue.ts) pass content.title to Octokit directly and use
// this function only for the body.
import type { ContentNode } from '../types.js';

function renderNode(node: ContentNode): string {
  switch (node.type) {
    case 'heading':
      return `${'#'.repeat(node.level)} ${node.text}`;
    case 'paragraph':
      return node.text;
    case 'list':
      return node.items.map((item) => `- ${item}`).join('\n');
    case 'image':
      return `![${node.altText}](${node.url})`;
    case 'codeBlock':
      return `\`\`\`${node.language}\n${node.content}\n\`\`\``;
  }
}

export function renderToMarkdown(nodes: readonly ContentNode[]): string {
  return nodes.map(renderNode).join('\n\n');
}
