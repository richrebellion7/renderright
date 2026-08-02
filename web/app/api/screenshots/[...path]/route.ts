// Serves real captured screenshot files (core/screenshots/*.png, path values exactly as
// recorded in RunCapture.screenshotPath / VerificationResult.before|afterScreenshot) to
// the browser — these live outside web/public/, so Next.js's static serving can't reach
// them directly. Path-traversal-safe: resolves strictly under the monorepo root and
// rejects anything that escapes it.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = resolve(join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..', '..'));

export async function GET(_request: Request, { params }: { params: Promise<{ path: string[] }> }) {
  const { path: segments } = await params;
  const relativePath = normalize(segments.join('/'));

  if (relativePath.startsWith('..') || relativePath.includes('..')) {
    return new Response('Invalid path.', { status: 400 });
  }

  const absolutePath = resolve(join(REPO_ROOT, relativePath));
  if (!absolutePath.startsWith(REPO_ROOT) || !existsSync(absolutePath)) {
    return new Response('Not found.', { status: 404 });
  }

  const file = readFileSync(absolutePath);
  return new Response(new Uint8Array(file), {
    headers: { 'Content-Type': 'image/png', 'Cache-Control': 'no-cache' },
  });
}
