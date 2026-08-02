// Engine-internal shapes for the GitHub engine. Not part of the shared type contracts
// (core/src/types/index.ts) — nothing outside github/ needs these.

/**
 * One structural unit of rendered content, deliberately flat rather than a nested
 * section tree — Markdown's own structure is inherently sequential and
 * heading-delimited, so an explicit nesting layer would add structure the final
 * rendering doesn't need and tests don't benefit from. Every content-assembly function
 * returns ContentNode[]; renderToMarkdown.ts is the only code that interprets these.
 */
export type ContentNode =
  | { type: 'heading'; level: number; text: string }
  | { type: 'paragraph'; text: string }
  | { type: 'list'; items: string[] }
  | { type: 'image'; altText: string; url: string }
  | { type: 'codeBlock'; language: string; content: string };

/** A title plus its fully-assembled body content, ready for renderToMarkdown.ts. */
export interface ReportContent {
  title: string;
  nodes: ContentNode[];
}

/**
 * Thrown by githubClient.ts when required GitHub configuration (auth token, target
 * repository) is absent from the environment. This is a routine runtime condition, not
 * an implementation failure — mirrors NoConfidentRepairError (Repair) and
 * BuildStartFailure (Verification) as a distinct, caught-by-name control-flow signal.
 * github/index.ts catches this specifically and reports it as a deterministic
 * { kind: 'no-artifact', reason } outcome — it must never surface as an uncaught
 * exception that crashes the pipeline.
 */
export class MissingGitHubConfigError extends Error {
  constructor(missingVariableNames: string[]) {
    super(
      `GitHub configuration is incomplete — missing environment variable(s): ${missingVariableNames.join(', ')}. ` +
        'Set GITHUB_TOKEN, GITHUB_REPO_OWNER, and GITHUB_REPO_NAME to enable PR/Issue creation.',
    );
    this.name = 'MissingGitHubConfigError';
  }
}
