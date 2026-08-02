import { NextResponse } from 'next/server';
import { confirmImplementPr } from '@/lib/implement';

export async function POST(
  _request: Request,
  { params }: { params: Promise<{ runId: string; recommendationId: string }> },
) {
  const { runId, recommendationId } = await params;

  try {
    const record = await confirmImplementPr(runId, recommendationId);
    return NextResponse.json(record);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : String(error) },
      { status: 400 },
    );
  }
}
