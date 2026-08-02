// Real pipeline (Screenshot through Verification, via the real orchestrator), Octokit
// mocked — asserts the CORRECT GitHubOutcome kind for whatever the current real
// pipeline actually produces, read dynamically from the same run's own RunSummary.
// Never hardcodes a specific observation/repair count: a real Detection bug fix earlier
// in this project changed what the real pipeline detects/verifies, and this test must
// stay correct regardless of what that number currently is.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const loadGithubConfigMock = vi.fn();
const createGithubClientMock = vi.fn();
const createPullRequestMock = vi.fn();
const createIssueMock = vi.fn();

vi.mock('../../src/engines/github/octokit/githubClient.js', () => ({
  loadGithubConfig: loadGithubConfigMock,
  createGithubClient: createGithubClientMock,
}));
vi.mock('../../src/engines/github/octokit/createPullRequest.js', () => ({
  createPullRequest: createPullRequestMock,
}));
vi.mock('../../src/engines/github/octokit/createIssue.js', () => ({ createIssue: createIssueMock }));

const { runPipeline } = await import('../../src/orchestrator/stateMachine.js');
const { collectLeafValues } = await import('./github/completenessHelper.js');

beforeEach(() => {
  vi.clearAllMocks();
  loadGithubConfigMock.mockReturnValue({ token: 'fake-token', owner: 'acme', repo: 'widgets', baseBranch: 'main' });
  createGithubClientMock.mockReturnValue({});
  createPullRequestMock.mockResolvedValue({
    prUrl: 'https://github.com/acme/widgets/pull/1',
    branchName: 'renderright/fix-1',
    commitShas: ['abc123'],
  });
  createIssueMock.mockResolvedValue({ issueUrl: 'https://github.com/acme/widgets/issues/1', issueNumber: 1 });
});

describe('github.integration — real pipeline against the live Playground, Octokit mocked', () => {
  it(
    'produces the GitHubOutcome kind that correctly corresponds to what this run actually verified, and passes fully evidence-complete, correctly-structured content to the mocked Octokit-facing call',
    async () => {
      const result = await runPipeline();

      expect(result.finalState).toBe('COMPLETE');

      const { verifiedCount, totalIssuesDetected } = result.summary;
      const outcome = result.summary.githubOutcome;

      if (verifiedCount > 0) {
        // At least one repair was verified this run -> the PR path, never the Issue path.
        expect(outcome.kind).toBe('pull-request');
        expect(createPullRequestMock).toHaveBeenCalledTimes(1);
        expect(createIssueMock).not.toHaveBeenCalled();

        const [, , title, body, repairs] = createPullRequestMock.mock.calls[0];
        expect(typeof title).toBe('string');
        expect(title.length).toBeGreaterThan(0);
        expect(typeof body).toBe('string');
        expect(repairs).toHaveLength(verifiedCount);

        // Every field of every real VerifiedRepair passed to Octokit's caller is
        // findable in the real rendered body — the same completeness invariant
        // buildPrContent.test.ts proves systematically against synthetic data, checked
        // here against genuinely real pipeline evidence end-to-end.
        for (const repair of repairs as unknown[]) {
          const leaves = collectLeafValues(repair).filter((leaf: string) => leaf.length > 0);
          const missing = leaves.filter((leaf: string) => !body.includes(leaf));
          expect(missing).toEqual([]);
        }
      } else if (totalIssuesDetected > 0) {
        // Issues were detected, but none were verified this run -> the Issue path.
        expect(outcome.kind).toBe('issue');
        expect(createIssueMock).toHaveBeenCalledTimes(1);
        expect(createPullRequestMock).not.toHaveBeenCalled();

        const [, , title, body] = createIssueMock.mock.calls[0];
        expect(typeof title).toBe('string');
        expect(title.length).toBeGreaterThan(0);
        expect(body).toContain('Limitations');
        expect(body).toContain('RenderRight never merges automatically');
      } else {
        // Nothing was detected at all -> no-artifact, no Octokit call whatsoever.
        expect(outcome.kind).toBe('no-artifact');
        expect(createPullRequestMock).not.toHaveBeenCalled();
        expect(createIssueMock).not.toHaveBeenCalled();
      }
    },
    300_000,
  );
});
