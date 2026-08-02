import { NextResponse } from 'next/server';
import { confirmImplementPr } from '@/lib/implement';
import { getGithubAccessToken } from '@/lib/githubSession';

export async function POST(
  _request: Request,
  { params }: { params: Promise<{ runId: string; recommendationId: string }> },
) {
  const { runId, recommendationId } = await params;

  try {
    const githubAccessToken = await getGithubAccessToken();
    const record = await confirmImplementPr(runId, recommendationId, githubAccessToken);
    return NextResponse.json(record);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : String(error) },
      { status: 400 },
    );
  }
}
