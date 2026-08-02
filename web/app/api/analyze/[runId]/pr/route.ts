import { NextResponse } from 'next/server';
import { createPullRequestForRun } from '@/lib/pipeline';
import { getGithubAccessToken } from '@/lib/githubSession';

export async function POST(_request: Request, { params }: { params: Promise<{ runId: string }> }) {
  const { runId } = await params;

  try {
    const githubAccessToken = await getGithubAccessToken();
    const record = await createPullRequestForRun(runId, githubAccessToken);
    return NextResponse.json(record);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : String(error) },
      { status: 500 },
    );
  }
}
