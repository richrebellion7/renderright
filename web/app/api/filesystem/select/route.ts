import { NextResponse } from 'next/server';
import { validateProjectFolder } from '@/lib/localFilesystem';

/**
 * The project picker's confirmation step (Part 1, v4 handoff): validates the folder the
 * user navigated to in the "Select Project Folder" dialog — exists, is a Git repository,
 * contains a package.json — before it's ever offered as an analyzable repository.
 */
export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const path = body?.path;
  if (!path || typeof path !== 'string') {
    return NextResponse.json({ ok: false, reason: 'not-found', message: 'No folder was selected.' }, { status: 400 });
  }
  return NextResponse.json(validateProjectFolder(path));
}
