import { NextResponse } from 'next/server';
import { getRunResult } from '@/lib/pipeline';

export async function GET(_request: Request, { params }: { params: Promise<{ runId: string }> }) {
  const { runId } = await params;
  const record = getRunResult(runId);

  if (!record) {
    return NextResponse.json({ error: `No run found for id "${runId}".` }, { status: 404 });
  }

  return NextResponse.json(record);
}
