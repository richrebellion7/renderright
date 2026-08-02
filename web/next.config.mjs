/** @type {import('next').NextConfig} */
const nextConfig = {
  // core/ is imported only from server-side code (Route Handlers) and shells out to
  // git/npm and launches Playwright — it must never be bundled for the client, and its
  // native/child-process usage means it needs to run as a real Node.js module rather
  // than be traced/bundled by webpack.
  serverExternalPackages: ['@renderright/core', 'playwright', '@octokit/rest'],
};

export default nextConfig;
