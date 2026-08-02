import { NextResponse } from 'next/server';
import { listLocalRepositories } from '@/lib/pipeline';

export async function GET() {
  const repositories = listLocalRepositories();
  return NextResponse.json(repositories);
}
