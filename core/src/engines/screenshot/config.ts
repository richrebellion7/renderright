// Kept in sync manually with docs/environment-contract.md — if the Playground's route
// list or the widths used for the "mobile"/"desktop" breakpoints ever change there,
// update these constants to match.

/** Every Playground route the Screenshot engine captures. */
export const ROUTES = ['/', '/products'] as const;

/** Viewport sizes captured for each route. Widths must match environment-contract.md exactly. */
export const VIEWPORTS = {
  mobile: { width: 390, height: 844 },
  desktop: { width: 1440, height: 900 },
} as const;

/** Where the Playground dev server is expected to already be running. */
export const PLAYGROUND_BASE_URL = 'http://localhost:5173';
