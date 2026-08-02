import { NextResponse } from 'next/server';
import { startAnalysis } from '@/lib/pipeline';
import type { StartAnalysisInput } from '@/lib/types';

export async function POST(request: Request) {
  const body = (await request.json()) as Partial<StartAnalysisInput>;

  if (!body.repositoryPath || !body.targetUrl || !body.urlMode) {
    return NextResponse.json(
      { error: 'repositoryPath, targetUrl, and urlMode are all required.' },
      { status: 400 },
    );
  }

  const { runId } = startAnalysis({
    repositoryPath: body.repositoryPath,
    targetUrl: body.targetUrl,
    urlMode: body.urlMode,
  });

  return NextResponse.json({ runId });
}
