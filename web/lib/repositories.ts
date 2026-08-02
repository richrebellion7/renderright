// Thin re-export — the real implementation moved to localFilesystem.ts (v2
// productization, Part 1), which also backs the new interactive folder browser.
export { listLocalRepositories } from './localFilesystem';
