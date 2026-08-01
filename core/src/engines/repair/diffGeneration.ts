// Shared unified-diff computation (D3/D4), used by every deterministic strategy so
// diff-formatting logic exists once, not once per strategy. Every strategy computes
// its transform precisely via the TypeScript Compiler API, then hands the before/after
// file content here — this module never inspects or cares about *why* content changed,
// only *what* changed, textually.
const DEFAULT_CONTEXT_LINES = 3;

/**
 * Computes a standard unified diff string between a file's original and new content,
 * minimal (common prefix/suffix trimmed to a small context window) rather than a
 * whole-file rewrite — every strategy's transform touches a narrow, single region, so
 * this stays accurate without needing a general-purpose line-diff algorithm. Returns
 * '' if the content is unchanged.
 */
export function generateUnifiedDiff(
  filePath: string,
  originalContent: string,
  newContent: string,
  contextLines: number = DEFAULT_CONTEXT_LINES,
): string {
  if (originalContent === newContent) return '';

  const oldLines = originalContent.split('\n');
  const newLines = newContent.split('\n');

  let prefixLen = 0;
  while (
    prefixLen < oldLines.length &&
    prefixLen < newLines.length &&
    oldLines[prefixLen] === newLines[prefixLen]
  ) {
    prefixLen += 1;
  }

  let suffixLen = 0;
  const maxSuffix = Math.min(oldLines.length - prefixLen, newLines.length - prefixLen);
  while (
    suffixLen < maxSuffix &&
    oldLines[oldLines.length - 1 - suffixLen] === newLines[newLines.length - 1 - suffixLen]
  ) {
    suffixLen += 1;
  }

  const oldChangedStart = prefixLen;
  const oldChangedEnd = oldLines.length - suffixLen;
  const newChangedStart = prefixLen;
  const newChangedEnd = newLines.length - suffixLen;

  const contextBefore = Math.min(contextLines, prefixLen);
  const contextAfter = Math.min(contextLines, suffixLen);

  const hunkOldStart = oldChangedStart - contextBefore;
  const hunkNewStart = newChangedStart - contextBefore;
  const hunkOldCount = oldChangedEnd - oldChangedStart + contextBefore + contextAfter;
  const hunkNewCount = newChangedEnd - newChangedStart + contextBefore + contextAfter;

  const lines: string[] = [
    `--- a/${filePath}`,
    `+++ b/${filePath}`,
    `@@ -${hunkOldStart + 1},${hunkOldCount} +${hunkNewStart + 1},${hunkNewCount} @@`,
  ];

  for (let i = 0; i < contextBefore; i += 1) {
    lines.push(` ${oldLines[oldChangedStart - contextBefore + i]}`);
  }
  for (let i = oldChangedStart; i < oldChangedEnd; i += 1) {
    lines.push(`-${oldLines[i]}`);
  }
  for (let i = newChangedStart; i < newChangedEnd; i += 1) {
    lines.push(`+${newLines[i]}`);
  }
  for (let i = 0; i < contextAfter; i += 1) {
    lines.push(` ${oldLines[oldChangedEnd + i]}`);
  }

  return lines.join('\n') + '\n';
}

/**
 * A unified diff representing a brand-new file's creation (the traditional
 * `--- /dev/null` convention `git apply` recognizes), used by the missing-image
 * strategy for the placeholder SVG asset it generates alongside correcting products.ts.
 */
export function generateNewFileDiff(filePath: string, content: string): string {
  const lines = content.split('\n');
  // A trailing '' from a final newline shouldn't be counted/emitted as its own line.
  const emitLines = lines[lines.length - 1] === '' ? lines.slice(0, -1) : lines;

  const diffLines: string[] = [
    `--- /dev/null`,
    `+++ b/${filePath}`,
    `@@ -0,0 +1,${emitLines.length} @@`,
    ...emitLines.map((line) => `+${line}`),
  ];

  return diffLines.join('\n') + '\n';
}

/** Concatenates multiple unified-diff blocks into one multi-file diff string (D4). */
export function combineDiffs(...diffs: string[]): string {
  return diffs.filter((diff) => diff.length > 0).join('');
}
