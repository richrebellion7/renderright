// GitHub OAuth (v2 productization, Part 3) — the only place a GitHub credential is ever
// obtained from anywhere other than the operator's own environment. A user connecting
// GitHub here never types a token, owner, or repo name; everything downstream (repo
// listing, PR/Issue creation) is driven by this real, scoped OAuth session.
import NextAuth from 'next-auth';
import GitHub from 'next-auth/providers/github';

export const { handlers, auth, signIn, signOut } = NextAuth({
  // Auth.js validates the incoming request's Host header against a trusted list in
  // production, and refuses (a real 500 on /api/auth/session, breaking every page's
  // session check) unless that host is either AUTH_URL or explicitly trusted. This app
  // is always deployed behind a TLS-terminating reverse proxy it doesn't control the
  // hostname of ahead of time (Fly.io, Railway, or a developer's own localhost) — trusting
  // the proxy's forwarded host is the correct, standard call for exactly this shape of
  // deployment, not a security downgrade (the proxy itself is what actually terminates
  // TLS and is the only thing that can set this header from outside).
  trustHost: true,
  providers: [
    GitHub({
      // 'repo' is required to open pull requests/issues on the user's behalf (Part 3);
      // 'read:user' is enough to show who's connected. Auth.js reads
      // AUTH_GITHUB_ID/AUTH_GITHUB_SECRET from the environment by convention when no
      // explicit clientId/clientSecret is passed here.
      authorization: { params: { scope: 'read:user repo' } },
    }),
  ],
  callbacks: {
    // The GitHub access token only exists on the `account` object at the moment of
    // sign-in — it has to be copied onto the persisted JWT here to survive past that
    // first request; every later `auth()` call reads it back off the token, not GitHub.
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
