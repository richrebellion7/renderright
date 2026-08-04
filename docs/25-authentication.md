# 25 — Authentication

## Scope: one identity provider, one purpose

RenderRight has exactly one authentication mechanism: GitHub OAuth via Auth.js v5
(`next-auth@^5.0.0-beta.32`). There is no username/password login, no separate account
system, and no session storage beyond a stateless JWT — consistent with the "no database
anywhere in this product" discipline (see [29-storage.md](29-storage.md)). Signing in
exists for exactly one reason: to obtain a real, scoped GitHub access token on the
user's behalf, never to gate access to the product itself (Local Development mode
requires no sign-in at all — see [28-local-vs-cloud.md](28-local-vs-cloud.md)).

`web/lib/auth.ts`'s own header comment states this precisely:

> "GitHub OAuth — the only place a GitHub credential is ever obtained from anywhere
> other than the operator's own environment. A user connecting GitHub here never types
> a token, owner, or repo name; everything downstream (repo listing, PR/Issue creation)
> is driven by this real, scoped OAuth session."

## The exact configuration

```ts
export const { handlers, auth, signIn, signOut } = NextAuth({
  trustHost: true,
  providers: [
    GitHub({
      authorization: { params: { scope: 'read:user repo' } },
    }),
  ],
  callbacks: {
    async jwt({ token, account }) {
      if (account?.access_token) {
        token.githubAccessToken = account.access_token;
      }
      return token;
    },
    async session({ session, token }) {
      return { ...session, githubAccessToken: token.githubAccessToken as string | undefined };
    },
  },
});
```

- **Scope**: `'read:user repo'` — `repo` is required to open pull requests/issues on the
  user's behalf, `read:user` is enough to show who's connected. Auth.js reads
  `AUTH_GITHUB_ID`/`AUTH_GITHUB_SECRET` from the environment by convention, since no
  explicit `clientId`/`clientSecret` is passed — these two env vars are the sole
  credential source, never hardcoded.
- **`trustHost: true`** — required specifically because this app is always deployed
  behind a reverse proxy whose hostname it doesn't control ahead of time. See
  [30-deployment.md](30-deployment.md) for the full incident this fixed (a real
  `UntrustedHost` production bug) and the exact rationale comment.
- **JWT session strategy** (the default, since no `session: { strategy: 'database' }`
  or adapter is configured) — sessions are stateless signed JWTs, not database rows.

## How the GitHub access token survives past sign-in

The `jwt` callback's own comment explains a real, easy-to-get-wrong mechanic:

> "The GitHub access token only exists on the `account` object at the moment of
> sign-in — it has to be copied onto the persisted JWT here to survive past that first
> request; every later `auth()` call reads it back off the token, not GitHub."

Concretely: on the initial sign-in request, Auth.js's `jwt` callback receives a
populated `account` object containing the OAuth provider's tokens. The callback copies
`account.access_token` onto `token.githubAccessToken`, and this JWT — not the `account`
object, which never persists — is what gets signed and stored in the session cookie. On
every subsequent request, `account` is `undefined` (no fresh sign-in happened), so the
`if (account?.access_token)` guard is false and the previously-stored
`token.githubAccessToken` simply passes through unchanged. The `session` callback then
copies it onto the returned `session` object, which is what makes
`session.githubAccessToken` retrievable anywhere server-side via `auth()`.

`web/types/next-auth.d.ts` extends Auth.js's own `Session` and `JWT` interfaces via
TypeScript declaration merging (`githubAccessToken?: string` on both) — without this
file, TypeScript would reject every access to that field, since Auth.js's built-in types
don't declare it.

## `web/lib/githubSession.ts` — the only place a token is read

> "Server-side helpers for reading the connected GitHub session — the one place the web
> layer reads a user's real OAuth access token, always via Auth.js's own session, never
> from a form field or a stored secret."

- **`getGithubAccessToken()`** — `(await auth())?.githubAccessToken`. Used by
  `POST /api/analyze` to resolve a token for `githubConfigOverrides`, and by
  `listAuthenticatedGithubRepositories`.
- **`getGithubUser()`** — reads `session.user.name`/`session.user.image` (Auth.js's
  default GitHub profile mapping — the display name, not necessarily the `@handle`),
  falling back to `'GitHub user'` if absent.
- **`listAuthenticatedGithubRepositories()`** — a real, paginated Octokit call
  (`octokit.repos.listForAuthenticatedUser`, sorted by `updated`, across owner +
  collaborator + organization-member affiliations) against the user's own token. If no
  token exists (not signed in), returns `[]` immediately — no error, just nothing to
  show.
- **`detectGithubCapabilityTier(token, owner, repo)`** — a single, read-only
  `octokit.repos.getContent` call for the known Playground marker path
  (`playground/src/components/ProductCard.tsx`); success means `'full-analysis'`,
  a 404 means `'visual-detection-only'`. This mirrors `localFilesystem.ts`'s identical
  local `existsSync` check exactly, just performed remotely via the GitHub Contents
  API — **no clone ever happens** just to determine this.

## What authentication does *not* gate

Being signed in changes exactly two things: which repositories `GithubRepoPicker`
offers, and whether GitHub PR/Issue creation is possible for a given run. It never gates
the deterministic pipeline itself, never gates BYOK AI configuration, and never gates
Local Development mode. This matches [02-project-vision.md](02-project-vision.md)'s
framing directly — GitHub is "a fully optional capability," never a login wall.

## See also

[24-api.md](24-api.md), [26-byok.md](26-byok.md), [27-oauth.md](27-oauth.md),
[28-local-vs-cloud.md](28-local-vs-cloud.md), [29-storage.md](29-storage.md),
[30-deployment.md](30-deployment.md), [32-security.md](32-security.md)
