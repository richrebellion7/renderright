# RenderRight — single persistent container running the whole product: the Next.js web
# app, core/'s deterministic pipeline (Playwright, git worktrees), and the Playground
# demo app RenderRight analyzes in Local Development mode. No serverless functions, no
# worker split — one always-on process is exactly what this architecture needs (real
# git worktree + npm install + dev-server provisioning per repair, live SSE streams
# backed by in-process memory, multi-minute pipeline runs). See DEPLOYMENT.md for why.
#
# Base image: Microsoft's official Playwright image ships Chromium plus every system
# library it needs already installed and version-matched — far more reliable than
# hand-rolling apt-get for a headless-browser dependency tree. The tag MUST exactly
# match the playwright npm package's actually-resolved version (core/package.json pins
# "^1.49.1", but npm has resolved that to 1.62.0 as of this build — verify with
# `npm ls playwright` before bumping this tag, since a mismatch breaks browser launch
# at runtime with an executable-not-found error, not a build-time failure).
FROM mcr.microsoft.com/playwright:v1.62.0-noble

WORKDIR /app

# Install dependencies first, in their own layer, so a source-only change doesn't bust
# the (slow) npm ci layer cache.
COPY package.json package-lock.json ./
COPY core/package.json core/package.json
COPY web/package.json web/package.json
COPY playground/package.json playground/package.json
RUN npm ci

# The rest of the source — deliberately including .git: Verification's environment
# provisioning and GitHub Engine's PR creation both run real `git worktree add` against
# this repository's own history, which needs a real .git directory to exist, not just a
# working tree (see .dockerignore for what's excluded instead).
COPY . .

RUN npm run build --workspace=core
RUN npm run build --workspace=web

ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV HOST=0.0.0.0
ENV PORT=3000

EXPOSE 3000

RUN chmod +x docker-entrypoint.sh
CMD ["./docker-entrypoint.sh"]
