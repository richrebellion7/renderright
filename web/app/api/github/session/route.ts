import { NextResponse } from 'next/server';
import { getGithubUser } from '@/lib/githubSession';

/** Whether GitHub is connected right now, and who — never the token itself. */
export async function GET() {
  const user = await getGithubUser();
  return NextResponse.json({ connected: Boolean(user), user });
}
