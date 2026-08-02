import { NextResponse } from 'next/server';
import { startDesignReview } from '@/lib/designReview';

export async function POST(_request: Request, { params }: { params: Promise<{ runId: string }> }) {
  const { runId } = await params;

  try {
    startDesignReview(runId);
    return NextResponse.json({ started: true });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : String(error) },
      { status: 400 },
    );
  }
}
