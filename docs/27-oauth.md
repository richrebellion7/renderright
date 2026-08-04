# 27 — The GitHub OAuth Flow, End to End

[25-authentication.md](25-authentication.md) covers Auth.js's configuration and how a
token survives past sign-in. This chapter traces the actual user-facing flow, and — more
usefully for a future engineer — documents three real production bugs this flow
exhibited during development, each with a precise root cause and fix, since OAuth
misconfiguration failure modes are exactly the kind of thing that's expensive to
re-diagnose from scratch.

## The user-facing flow

```mermaid
sequenceDiagram
    actor Dev
    participant UI as GithubRepoPicker
    participant Auth as Auth.js<br/>(/api/auth/[...nextauth])
    participant GH as github.com

    Dev->>UI: selects "GitHub Repository" mode
    UI->>UI: fetch /api/github/session
    alt oauthConfigured: false
        UI-->>Dev: "GitHub sign-in isn't set up<br/>on this server yet" (honest message)
    else oauthConfigured: true, not signed in
        UI-->>Dev: "Sign in with GitHub" button
        Dev->>UI: clicks
        UI->>Auth: signIn('github')
        Auth->>GH: redirect to real authorize URL<br/>(client_id, redirect_uri, scope)
        GH-->>Dev: real GitHub login/consent screen
        Dev->>GH: authorizes
        GH->>Auth: redirect to /api/auth/callback/github?code=...
        Auth->>GH: exchange code for access_token
        Auth->>Auth: jwt callback stores token on JWT
        Auth-->>UI: session cookie set, redirect back
        UI->>UI: fetch /api/github/repositories (real Octokit call)
        UI-->>Dev: real repository list
    end
```

## Gating: never offering a button that could only fail

`GET /api/github/session` reports `{ connected: boolean; oauthConfigured: boolean }`,
where `oauthConfigured = Boolean(process.env.AUTH_GITHUB_ID && process.env.AUTH_GITHUB_SECRET)`.
`GithubRepoPicker` checks `oauthConfigured` **before** ever rendering a sign-in button —
if it's false, it shows an honest, plain-language message instead:

> "GitHub sign-in isn't set up on this server yet. Whoever runs this RenderRight
> instance needs to connect a GitHub OAuth App before anyone can sign in here. Local
> Development mode doesn't need this — it works right now with no sign-in at all."

This exact pattern — check real capability before offering an action, never let a user
discover unavailability by clicking into a broken flow — is the same discipline
[28-local-vs-cloud.md](28-local-vs-cloud.md) documents for Local Development mode's
native picker gating. It replaced an earlier version of this UI that offered the button
unconditionally, which leads to the first real bug below.

## Bug 1: `client_id=undefined` — a 404 with no explanation

**Symptom**: clicking "Sign in with GitHub" led to a generic GitHub 404 page, with the
browser's address bar showing `client_id=undefined` in the query string.

**Root cause**: no `AUTH_GITHUB_ID`/`AUTH_GITHUB_SECRET` were configured, so Auth.js
still constructed a real GitHub authorize URL — with a literal `undefined` substituted
for the client id — and GitHub, receiving a syntactically valid but meaningless
`client_id`, answered with its own generic, unhelpful 404. This is exactly the kind of
implementation detail a product should never expose to an end user as their first
experience of a broken flow.

**Fix**: the `oauthConfigured` gate described above. The sign-in button is never
rendered — let alone clicked — when the credentials that would make the resulting
authorize URL meaningful don't exist.

## Bug 2: `UntrustedHost` — every session check failing in production

**Symptom**: after fixing Bug 1 and deploying behind a real reverse proxy (Railway),
`/api/auth/session` started returning a 500 on every request, breaking every page's
session check, not just the sign-in flow.

**Root cause**: Auth.js validates the incoming request's `Host` header against a
trusted list in production, and refuses the request unless that host is either
`AUTH_URL` or explicitly marked trusted. This app is always deployed behind a
TLS-terminating reverse proxy whose hostname it doesn't control ahead of time (Fly.io,
Railway, or a developer's own machine) — the proxy forwards its own `Host` header, which
Auth.js's default validation rejects as untrusted.

**Fix**: `trustHost: true` in `auth.ts`'s config. The reasoning, quoted directly from the
codebase:

> "Trusting the proxy's forwarded host is the correct, standard call for exactly this
> shape of deployment, not a security downgrade — the proxy itself is what actually
> terminates TLS and is the only thing that can set this header from outside."

## Bug 3: the OAuth redirect silently pointed at `localhost:3000` in production

**Symptom**: after Bug 2's fix, `oauthConfigured` correctly reported `true` and the
sign-in button appeared — but the real GitHub authorize page's encoded `redirect_uri`
parameter read `https://localhost:3000/api/auth/callback/github`, not the actual
deployed domain. Had a user completed sign-in, GitHub would have redirected back to a
URL that doesn't exist publicly, silently breaking the callback.

**Root cause**: without an explicit `AUTH_URL`, Auth.js falls back to constructing URLs
from the internal `localhost:<PORT>` origin when building the GitHub redirect —
`trustHost: true` alone only stops Auth.js from *rejecting* the proxied `Host` header
(Bug 2's fix); it does not change *what URL Auth.js itself constructs* for the OAuth
redirect.

**Fix**: setting `AUTH_URL` explicitly to the real deployed URL (e.g.
`https://renderright-production.up.railway.app`) as an environment variable. This is
now documented as a practically-required variable in [30-deployment.md](30-deployment.md)'s
environment reference, with the distinction from `trustHost` spelled out explicitly
there to prevent this exact bug from being mis-diagnosed as already fixed once
`trustHost` was in place.

## Setting up a GitHub OAuth App for a fresh deployment

1. GitHub → Settings → Developer settings → OAuth Apps → New OAuth App.
2. **Homepage URL**: the real deployed URL.
3. **Authorization callback URL**: `<deployed-url>/api/auth/callback/github` — must
   match exactly, including scheme.
4. Copy the Client ID, generate a Client Secret.
5. Set `AUTH_GITHUB_ID`, `AUTH_GITHUB_SECRET`, and — per Bug 3 above — `AUTH_URL` as
   environment variables on the deployment, then redeploy/restart.

## See also

[24-api.md](24-api.md), [25-authentication.md](25-authentication.md),
[26-byok.md](26-byok.md), [28-local-vs-cloud.md](28-local-vs-cloud.md),
[30-deployment.md](30-deployment.md), [32-security.md](32-security.md)
