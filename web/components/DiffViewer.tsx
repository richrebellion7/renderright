'use client';

import ReactDiffViewer from 'react-diff-viewer-continued';

/** Professional GitHub-style syntax-highlighted diff viewer (Additional Product Requirement #4). */
export function DiffViewer({ diff, targetFile }: { diff: string; targetFile: string }) {
  const { before, after } = splitUnifiedDiff(diff);

  return (
    <div className="overflow-hidden rounded-md border border-border text-xs">
      <div className="border-b border-border bg-secondary px-3 py-1.5 font-mono text-muted-foreground">{targetFile}</div>
      <ReactDiffViewer
        oldValue={before}
        newValue={after}
        splitView={false}
        useDarkTheme={false}
        styles={{
          contentText: { fontSize: '0.75rem', fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace' },
        }}
      />
    </div>
  );
}

/** Reconstructs approximate before/after file bodies from a unified diff's hunk lines, for the diff viewer's side-by-side rendering. */
function splitUnifiedDiff(diff: string): { before: string; after: string } {
  const before: string[] = [];
  const after: string[] = [];

  for (const line of diff.split('\n')) {
    if (line.startsWith('---') || line.startsWith('+++') || line.startsWith('@@') || line.startsWith('diff ')) {
      continue;
    }
    if (line.startsWith('-')) {
      before.push(line.slice(1));
    } else if (line.startsWith('+')) {
      after.push(line.slice(1));
    } else {
      before.push(line.slice(1));
      after.push(line.slice(1));
    }
  }

  return { before: before.join('\n'), after: after.join('\n') };
}
