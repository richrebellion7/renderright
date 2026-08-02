import { NextResponse } from 'next/server';
import { createPullRequestForRun } from '@/lib/pipeline';

export async function POST(_request: Request, { params }: { params: Promise<{ runId: string }> }) {
  const { runId } = await params;

  try {
    const record = await createPullRequestForRun(runId);
    return NextResponse.json(record);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : String(error) },
      { status: 500 },
    );
  }
}
