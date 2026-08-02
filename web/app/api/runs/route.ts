import { NextResponse } from 'next/server';
import { listRuns } from '@/lib/runStore';

/** The Previous Runs page's data source (Additional Product Requirement #7) — every
 * persisted run, newest first, read directly from the per-run JSON files. */
export async function GET() {
  return NextResponse.json(listRuns());
}
