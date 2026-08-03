import { NextResponse } from 'next/server';
import { listAuthenticatedGithubRepositories } from '@/lib/githubSession';

export async function GET() {
  const repositories = await listAuthenticatedGithubRepositories();
  return NextResponse.json(repositories);
}
