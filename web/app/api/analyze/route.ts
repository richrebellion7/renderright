import { NextResponse } from 'next/server';
import { startAnalysis } from '@/lib/pipeline';
import { getGithubAccessToken } from '@/lib/githubSession';
import type { StartAnalysisInput } from '@/lib/types';

export async function POST(request: Request) {
  const body = (await request.json()) as Partial<StartAnalysisInput>;

  if (body.source === 'local') {
    if (!body.repositoryPath || !body.targetUrl || !body.urlMode) {
      return NextResponse.json(
        { error: 'repositoryPath, targetUrl, and urlMode are all required for Local mode.' },
        { status: 400 },
      );
    }
  } else if (body.source === 'github') {
    if (!body.githubOwner || !body.githubRepoName || !body.targetUrl) {
      return NextResponse.json(
        { error: 'githubOwner, githubRepoName, and targetUrl are all required for GitHub mode.' },
        { status: 400 },
      );
    }
  } else {
    return NextResponse.json({ error: 'A valid source ("local" or "github") is required.' }, { status: 400 });
  }

  const githubAccessToken = await getGithubAccessToken();
  const { runId } = await startAnalysis(body as StartAnalysisInput, githubAccessToken);

  return NextResponse.json({ runId });
}
