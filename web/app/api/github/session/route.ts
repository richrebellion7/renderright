import { NextResponse } from 'next/server';
import { getGithubUser } from '@/lib/githubSession';

/**
 * Whether GitHub is connected right now (and who), plus whether GitHub sign-in is even
 * possible on this server at all. Without this, clicking "Sign in with GitHub" with no
 * OAuth App configured sends the browser to a real GitHub URL with client_id=undefined,
 * which GitHub answers with a plain 404 — a confusing, developer-facing failure mode
 * this route exists specifically to replace with an honest, in-product message instead.
 */
export async function GET() {
  const user = await getGithubUser();
  const oauthConfigured = Boolean(process.env.AUTH_GITHUB_ID && process.env.AUTH_GITHUB_SECRET);
  return NextResponse.json({ connected: Boolean(user), user, oauthConfigured });
}
