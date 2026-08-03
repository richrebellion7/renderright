import { NextResponse } from 'next/server';
import { checkNativePickerAvailability } from '@/lib/nativeFolderPicker';

/**
 * Gates Local Development mode itself (Part 1, v5 handoff) — a cheap check, never opens
 * a real dialog, so the landing page can honestly disable the mode with an explanation
 * on any deployment with no graphical desktop session (Railway, Fly.io) instead of
 * offering a "Browse for Project" button that could only ever fail.
 */
export async function GET() {
  return NextResponse.json(checkNativePickerAvailability());
}
