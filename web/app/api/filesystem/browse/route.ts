import { NextResponse } from 'next/server';
import { browseDirectory } from '@/lib/localFilesystem';

/**
 * The Local Development Mode folder browser's data source (Part 1 of the v2 handoff).
 * Only ever lists directories on the machine running this server — meaningful
 * exclusively for a self-hosted, single-user install (see localFilesystem.ts's header
 * comment for why a browser page cannot supply a real OS path any other way).
 */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const path = searchParams.get('path') ?? undefined;

  try {
    return NextResponse.json(browseDirectory(path));
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : String(error) }, { status: 400 });
  }
}
