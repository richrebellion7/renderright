// Parses a unified-diff string's own file headers (---/+++ markers, including the
// /dev/null new-file creation marker) to determine which files a patch touches (D4).
// Reviewer needs no filesystem access to check scope consistency — it never applies
// the diff, never reads current file content; the diff's own text is the complete,
// self-describing source of truth for "what does this patch claim to touch."
export interface DiffTouchedFiles {
  modifiedFiles: string[];
  createdFiles: string[];
}

/**
 * Scans every `--- `/`+++ ` header pair in a (possibly multi-file) unified-diff
 * string. A pair whose `---` side is `/dev/null` describes a newly-created file (the
 * path comes from the `+++` side); every other pair describes a modification to an
 * existing file.
 */
export function parseDiffHeaders(diff: string): DiffTouchedFiles {
  const lines = diff.split('\n');
  const modifiedFiles: string[] = [];
  const createdFiles: string[] = [];

  for (let i = 0; i < lines.length; i += 1) {
    const oldHeaderLine = lines[i];
    if (!oldHeaderLine.startsWith('--- ')) continue;

    const newHeaderLine = lines[i + 1];
    if (!newHeaderLine || !newHeaderLine.startsWith('+++ ')) continue;

    const oldHeader = oldHeaderLine.slice(4).trim();
    const newHeader = newHeaderLine.slice(4).trim();
    const newPath = newHeader.startsWith('b/') ? newHeader.slice(2) : newHeader;

    if (oldHeader === '/dev/null') {
      createdFiles.push(newPath);
    } else {
      modifiedFiles.push(newPath);
    }
  }

  return { modifiedFiles, createdFiles };
}
