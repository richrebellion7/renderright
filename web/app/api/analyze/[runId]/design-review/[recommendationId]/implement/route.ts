import { NextResponse } from 'next/server';
import { runImplement } from '@/lib/implement';

export async function POST(
  _request: Request,
  { params }: { params: Promise<{ runId: string; recommendationId: string }> },
) {
  const { runId, recommendationId } = await params;

  try {
    const record = await runImplement(runId, recommendationId);
    return NextResponse.json(record);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : String(error) },
      { status: 400 },
    );
  }
}
