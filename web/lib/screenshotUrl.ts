/** Builds the /api/screenshots URL for a real screenshotPath value (e.g. "core/screenshots/home-desktop.png"). */
export function screenshotUrl(screenshotPath: string): string {
  return `/api/screenshots/${screenshotPath
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/')}`;
}
