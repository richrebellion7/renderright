import { NextResponse } from 'next/server';
import { checkNativePickerAvailability, openNativeFolderPicker } from '@/lib/nativeFolderPicker';
import { validateProjectFolder } from '@/lib/localFilesystem';

/**
 * "Browse for Project" (Part 1, v5 handoff): opens a real native OS folder dialog on the
 * server's own desktop — self-hosted Local Development mode always shares a machine with
 * its own server process — waits for the user to pick a folder or cancel, then validates
 * whatever real absolute path comes back. The client never sees a path until the dialog
 * has already closed, and never renders any folder-navigation UI of its own.
 */
export async function POST() {
  const availability = checkNativePickerAvailability();
  if (!availability.available) {
    return NextResponse.json(
      { cancelled: false, ok: false, reason: 'not-found', message: availability.reason ?? 'Native folder picker is unavailable on this server.' },
      { status: 503 },
    );
  }

  try {
    const result = await openNativeFolderPicker();
    if (result.cancelled || !result.path) {
      return NextResponse.json({ cancelled: true });
    }
    return NextResponse.json({ cancelled: false, ...validateProjectFolder(result.path) });
  } catch (error) {
    return NextResponse.json(
      {
        cancelled: false,
        ok: false,
        reason: 'not-found',
        message: `Couldn't open the native folder picker: ${error instanceof Error ? error.message : String(error)}`,
      },
      { status: 500 },
    );
  }
}
