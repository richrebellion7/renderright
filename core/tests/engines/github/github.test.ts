import { beforeEach, describe, expect, it, vi } from 'vitest';

const loadGithubConfigMock = vi.fn();
const createGithubClientMock = vi.fn();
const createPullRequestMock = vi.fn();
const createIssueMock = vi.fn();
const buildPrContentMock = vi.fn();
const buildIssueContentMock = vi.fn();
const renderToMarkdownMock = vi.fn();

vi.mock('../../../src/engines/github/octokit/githubClient.js', () => ({
  loadGithubConfig: loadGithubConfigMock,
  createGithubClient: createGithubClientMock,
}));
vi.mock('../../../src/engines/github/octokit/createPullRequest.js', () => ({
  createPullRequest: createPullRequestMock,
}));
vi.mock('../../../src/engines/github/octokit/createIssue.js', () => ({ createIssue: createIssueMock }));
vi.mock('../../../src/engines/github/contentAssembly/buildPrContent.js', () => ({
  buildPrContent: buildPrContentMock,
}));
vi.mock('../../../src/engines/github/contentAssembly/buildIssueContent.js', () => ({
  buildIssueContent: buildIssueContentMock,
}));
vi.mock('../../../src/engines/github/rendering/renderToMarkdown.js', () => ({
  renderToMarkdown: renderToMarkdownMock,
}));

// Imported after the mocks above so index.ts's own imports resolve to the mocked modules.
const { generateGithubArtifact } = await import('../../../src/engines/github/index.js');
const { MissingGitHubConfigError } = await import('../../../src/engines/github/types.js');
const { makeFullyPopulatedRunSummary, makeFullyPopulatedVerifiedRepair } = await import('./fixtures.js');

beforeEach(() => {
  vi.clearAllMocks();
});

describe('generateGithubArtifact — 3-way routing (unit, dependencies mocked)', () => {
  it('returns no-artifact immediately when zero issues were detected — no content assembly, no config load, no Octokit call of any kind', async () => {
    const summary = makeFullyPopulatedRunSummary({ totalIssuesDetected: 0 });

    const outcome = await generateGithubArtifact([], summary);

    expect(outcome).toEqual({ kind: 'no-artifact', reason: expect.any(String) });
    expect(loadGithubConfigMock).not.toHaveBeenCalled();
    expect(createGithubClientMock).not.toHaveBeenCalled();
    expect(buildPrContentMock).not.toHaveBeenCalled();
    expect(buildIssueContentMock).not.toHaveBeenCalled();
    expect(createPullRequestMock).not.toHaveBeenCalled();
    expect(createIssueMock).not.toHaveBeenCalled();
  });

  it('returns no-artifact with the MissingGitHubConfigError message when GitHub configuration is incomplete — never crashes', async () => {
    loadGithubConfigMock.mockImplementation(() => {
      throw new MissingGitHubConfigError(['GITHUB_TOKEN']);
    });
    const summary = makeFullyPopulatedRunSummary({ totalIssuesDetected: 5 });

    const outcome = await generateGithubArtifact([], summary);

    expect(outcome.kind).toBe('no-artifact');
    expect(outcome.kind === 'no-artifact' && outcome.reason).toContain('GITHUB_TOKEN');
    expect(createPullRequestMock).not.toHaveBeenCalled();
    expect(createIssueMock).not.toHaveBeenCalled();
  });

  it('re-throws an unexpected (non-configuration) error from loadGithubConfig rather than misreporting it as no-artifact', async () => {
    loadGithubConfigMock.mockImplementation(() => {
      throw new Error('totally unrelated failure');
    });
    const summary = makeFullyPopulatedRunSummary({ totalIssuesDetected: 5 });

    await expect(generateGithubArtifact([], summary)).rejects.toThrow('totally unrelated failure');
  });

  it('routes to the Issue path when zero repairs were verified but issues were detected', async () => {
    loadGithubConfigMock.mockReturnValue({ token: 't', owner: 'acme', repo: 'widgets', baseBranch: 'main' });
    createGithubClientMock.mockReturnValue({});
    buildIssueContentMock.mockReturnValue({ title: 'Issue title', nodes: [] });
    renderToMarkdownMock.mockReturnValue('rendered body');
    createIssueMock.mockResolvedValue({ issueUrl: 'https://github.com/acme/widgets/issues/9', issueNumber: 9 });

    const summary = makeFullyPopulatedRunSummary({ totalIssuesDetected: 5 });
    const outcome = await generateGithubArtifact([], summary);

    expect(outcome).toEqual({ kind: 'issue', issueUrl: 'https://github.com/acme/widgets/issues/9', issueNumber: 9 });
    expect(buildIssueContentMock).toHaveBeenCalledTimes(1);
    expect(createIssueMock).toHaveBeenCalledTimes(1);
    expect(createPullRequestMock).not.toHaveBeenCalled();
    expect(buildPrContentMock).not.toHaveBeenCalled();
  });

  it('routes to the PR path when at least one repair was verified', async () => {
    loadGithubConfigMock.mockReturnValue({ token: 't', owner: 'acme', repo: 'widgets', baseBranch: 'main' });
    createGithubClientMock.mockReturnValue({});
    buildPrContentMock.mockReturnValue({ title: 'PR title', nodes: [] });
    renderToMarkdownMock.mockReturnValue('rendered body');
    createPullRequestMock.mockResolvedValue({
      prUrl: 'https://github.com/acme/widgets/pull/3',
      branchName: 'renderright/fix-123',
      commitShas: ['abc123'],
    });

    const repair = makeFullyPopulatedVerifiedRepair();
    const summary = makeFullyPopulatedRunSummary({ totalIssuesDetected: 5 });
    const outcome = await generateGithubArtifact([repair], summary);

    expect(outcome).toEqual({
      kind: 'pull-request',
      prUrl: 'https://github.com/acme/widgets/pull/3',
      branchName: 'renderright/fix-123',
      commitShas: ['abc123'],
    });
    expect(buildPrContentMock).toHaveBeenCalledTimes(1);
    expect(createPullRequestMock).toHaveBeenCalledTimes(1);
    expect(createIssueMock).not.toHaveBeenCalled();
    expect(buildIssueContentMock).not.toHaveBeenCalled();
  });
});
