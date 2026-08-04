# 29 — Storage

## The model: no database, one JSON file per run

`web/lib/runStore.ts`'s own header comment states the scope deliberately:

> "Per-run JSON persistence — no database, no ORM. One file per run under
> `web/data/runs/<runId>.json`, read/written directly. Sufficient for a single-user
> local demo tool to revisit a completed run afterward and for the Previous Runs page."

There are exactly two persisted stores in the whole product:

- **`web/data/runs/<runId>.json`** — one file per analysis run, the complete
  `RunRecord`.
- **`web/data/settings/ai-provider.json`** — the encrypted BYOK AI provider
  configuration (see [26-byok.md](26-byok.md) for the encryption scheme; this chapter
  covers only where and how it's written, not how it's encrypted).

Both are plain files on the container's own local filesystem — there is no external
database, no ORM, no migration system, and (as of this writing) no locking.

## `runStore.ts` — the exact mechanics

```ts
const RUNS_DIR = join(WEB_ROOT, 'data', 'runs');  // resolved from import.meta.url

function ensureRunsDir(): void { if (!existsSync(RUNS_DIR)) mkdirSync(RUNS_DIR, { recursive: true }); }
function runPath(runId: string): string { return join(RUNS_DIR, `${runId}.json`); }

export function saveRun(record: RunRecord): void {
  ensureRunsDir();
  writeFileSync(runPath(record.runId), JSON.stringify(record, null, 2), 'utf8');
}

export function loadRun(runId: string): RunRecord | undefined {
  if (!existsSync(runPath(runId))) return undefined;
  return JSON.parse(readFileSync(runPath(runId), 'utf8')) as RunRecord;
}

export function listRuns(): RunRecord[] {
  ensureRunsDir();
  return readdirSync(RUNS_DIR)
    .filter((name) => name.endsWith('.json'))
    .map((name) => JSON.parse(readFileSync(join(RUNS_DIR, name), 'utf8')) as RunRecord)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}
```

`saveRun` is a **full, synchronous file overwrite** every time it's called — there is no
incremental append and no partial update. `web/lib/pipeline.ts` calls it three times per
run: once with the initial `'running'` record (before the pipeline actually starts),
and once at completion with the final record. `listRuns` sorts by ISO-8601
`createdAt` string comparison, which is valid because ISO-8601 timestamps sort
lexically identically to chronologically — no date parsing needed.

**Real, acknowledged limitations of this design:**

- No indexing, no query capability beyond "read every file in the directory and sort in
  memory" — fine at the scale of a self-hosted tool's own run history, not fine at the
  scale of a shared, high-traffic deployment.
- No locking — if two async completion paths ever raced to write the same `runId` (not
  a normal occurrence in the current architecture, since one run's lifecycle is a single
  linear sequence), the last `writeFileSync` would simply win silently.
- The full `transitions` array (which can be large for a long, retry-heavy run) is
  rewritten in its entirety on every save, not appended.

None of these are treated as bugs — they're the honest cost of the deliberate "no
database" scope decision, appropriate for the tool's actual current scale (see
[13-engineering-philosophy.md](13-engineering-philosophy.md)'s Value 2, "don't design
for hypothetical future requirements").

## `runRegistry.ts` — the other half of storage, and why it exists separately

This is not persistent storage at all — it's an **in-process, in-memory** broadcast
buffer, and understanding why it's separate from `runStore.ts` is essential to
understanding the deployment constraint covered in
[05-complete-architecture.md](05-complete-architecture.md) and
[30-deployment.md](30-deployment.md). Its own header comment:

> "In-memory, single-process registry of runs currently executing or recently completed
> in this server process — the live data source for SSE streaming. Not a database; this
> is purely a broadcast/replay buffer for a run's real transition events while the Node
> process that's actually running the pipeline stays alive. Once a run completes, its
> full record is persisted to JSON (`runStore.ts`) — that JSON, not this registry, is
> the durable source of truth a later server restart or the Previous Runs page reads
> from."

The registry is anchored on `globalThis`, not a plain module-level variable, for a
specific, quoted reason:

> "Next.js's dev server compiles each Route Handler as its own module bundle, so two
> different routes (`POST /api/analyze` and `GET /api/analyze/[runId]/stream`) can
> otherwise end up with two separate instances of this module — and therefore two
> separate, disconnected Maps. `globalThis` is the one thing guaranteed to be shared
> across every bundle within the same Node.js process."

`Symbol.for('renderright.web.liveRuns')` (the *global* symbol registry variant, not a
plain `Symbol()`) is used specifically so the same symbol resolves identically across
separate module bundle instances, reinforcing the same guarantee.

### The pub/sub mechanics

```ts
interface LiveRun {
  transitions: TransitionLogEntry[];
  subscribers: Set<(entry: TransitionLogEntry) => void>;
  done: boolean;
}
```

- **`registerRun(runId)`** — creates an empty `LiveRun` entry.
- **`recordTransition(runId, entry)`** — appends to the replay buffer, then
  synchronously calls every current subscriber with the new entry.
- **`subscribeToRun(runId, onEntry, onDone)`** — first **replays every already-recorded
  transition** to the new subscriber (so a page refresh mid-run sees full history, not
  just what happens from that point on), then adds it to the live set. If the run isn't
  found in the registry at all (a crashed/restarted process, or a wrong `runId`), it
  calls `onDone()` immediately and returns a no-op unsubscribe — the SSE client just
  gets an instant, empty "done" event.
- **Completion is polled, not pushed**: each subscriber runs its own 250ms
  `setInterval` checking `run.done`, rather than `markRunDone` directly notifying
  subscribers. Only new *transitions* are pushed synchronously; "the run is over" is
  discovered by each subscriber independently polling.
- **`forgetRun(runId)`** — deletes a run's live buffer. **This function is exported but
  never actually called anywhere in the codebase.** In practice, the in-process
  registry's `Map` grows by one entry, with its full transition history, for every run
  ever started, for the entire lifetime of the server process. This is a real,
  low-severity-for-current-scale but genuine unbounded-memory-growth characteristic —
  see [34-limitations.md](34-limitations.md).

### Why this must be a single process, stated precisely

The `POST /api/analyze` request that calls `registerRun`/`recordTransition` and the
`GET /api/analyze/[runId]/stream` request that calls `subscribeToRun` must execute
inside the **same Node.js process and the same `globalThis` realm** for the `Map`
lookup by `runId` to succeed at all. On a serverless platform, each incoming request can
be routed to an independent, freshly-cold-started process or isolate with its own
memory — the `POST` that starts a run would register it in one ephemeral process's
memory, and the `GET .../stream` request, if routed to a different instance (which
serverless platforms neither guarantee against nor typically avoid), would find no such
`runId` in its own empty `Map`. `subscribeToRun` would immediately fire `onDone()` with
zero transitions replayed — a silently broken, empty live view. The pipeline itself,
running as a fired-and-not-awaited promise inside the original `POST` handler, would
also be at risk of being killed the moment that HTTP response completed, since nothing
about a serverless execution model keeps a process alive past its own request/response
lifecycle. `designReviewRegistry.ts` (see [22-design-review-ai.md](22-design-review-ai.md))
uses the identical pattern for streaming Design Review results, for the identical
reason.

This is the single clearest, most concrete piece of evidence for why
[30-deployment.md](30-deployment.md) rules out serverless deployment categorically,
independent of any other reason (Playwright, real `git worktree` provisioning) also
covered there.

## What data lives where, end to end

| Data | Lives in | Durable across a restart? |
|---|---|---|
| A run's full evidence trail (`RunRecord`) | `web/data/runs/<runId>.json` | Yes — this is the actual durable source of truth |
| A run's live-streaming buffer | In-process `runRegistry` (`globalThis`) | No — lost on restart; a reconnecting SSE client after a restart gets an immediate empty "done" |
| Captured screenshots | `core/screenshots/*.png` | Yes, as long as the volume persists (see [30-deployment.md](30-deployment.md)'s note on Railway's one-volume-per-service limit) |
| Transition log files | `core/logs/run-<timestamp>.log` | Yes, same volume consideration |
| BYOK AI provider settings (encrypted) | `web/data/settings/ai-provider.json` | Yes, same volume consideration |

## See also

[05-complete-architecture.md](05-complete-architecture.md), [08-data-flow.md](08-data-flow.md),
[24-api.md](24-api.md), [26-byok.md](26-byok.md), [30-deployment.md](30-deployment.md),
[33-performance.md](33-performance.md), [34-limitations.md](34-limitations.md)
