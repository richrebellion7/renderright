// STUB: will be replaced with real GitHub API (Octokit) branch/commit/PR creation in a
// later milestone (Milestone 8). Zero dependency footprint — no Octokit import here.
import type { PrResult } from '../../types/index.js';

/** Returns a fixture PR result, standing in for real branch/commit/PR creation. */
export async function generatePr(): Promise<PrResult> {
  return {
    prUrl: 'https://github.com/example-org/renderright/pull/1',
    branchName: 'renderright/fix-playground-defects',
    commitShas: ['a1b2c3d', 'e4f5a6b', 'c7d8e9f'],
  };
}
