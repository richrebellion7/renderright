# 22 — Design Review (AI)

## The one deliberate exception

[13-engineering-philosophy.md](13-engineering-philosophy.md) closes with a summary table
of every stage in the pipeline and whether it's deterministic or AI, and every single row
except one reads "Deterministic." The Design Review engine is that one row, and its own
source file says exactly why, in its own header comment — quoted here verbatim because it
is, as the research behind this handbook found, the single clearest architectural
statement in the whole subsystem:

> "Real Design Review Engine (v1 productization, provider-agnostic since v2) — the first
> and only place in the entire codebase where an LLM makes a judgment call about what's
> wrong or worth changing. Everywhere else (Screenshot, Detection, Code Intelligence,
> Planning, Repair's deterministic strategies, Reviewer, Verification, GitHub), that
> judgment remains exactly as deterministic as it has been since Milestone 4. Scoped
> exactly where subjective visual/UX polish lives, not bug detection."

That comment sits at the top of `core/src/engines/designReview/index.ts`, and it is worth
reading slowly, because every clause is load-bearing. "The first and only place" is not
marketing language — it's an architectural claim this chapter (and
[13-engineering-philosophy.md](13-engineering-philosophy.md)) will show is actually true
by exhaustively naming every AI call site in the product: there are exactly two, both
inside this one engine. "Scoped exactly where subjective visual/UX polish lives, not bug
detection" is the boundary statement — bugs (a broken image, overflowing text, a
non-wrapping row) are Detection's job, and Detection is, and stays, deterministic. Design
Review only ever runs after Detection, Repair, and Verification have already done their
deterministic work; it exists to answer a different, harder question those engines are
structurally incapable of answering.

## Why AI here, and provably nowhere else

[03-problem-statement.md](03-problem-statement.md) draws the line precisely: every
currently-handled defect category has "a *provable* geometric signature that doesn't
require judgment to detect" — a missing image is unambiguous because
`naturalWidth`/`naturalHeight` never populate, overflowing text is unambiguous because a
measured width exceeds a measured container, and so on. Design quality judgments — "this
spacing feels cramped," "this layout could be more visually balanced," "is this
typography consistent" — are not provable geometric facts. They are genuine
subjective/aesthetic judgment calls with no ground truth to check them against. That is
exactly the boundary [13-engineering-philosophy.md](13-engineering-philosophy.md)
describes as the *tested*, not assumed, conclusion: the project didn't start from "AI is
good, use it everywhere" or "AI is risky, avoid it everywhere." It reversed an earlier
proposal to make the *Planning* engine AI-based once Code Intelligence made a
deterministic alternative available (see `repo-state.md`, quoted at length in
[13-engineering-philosophy.md](13-engineering-philosophy.md)), and it kept asking the same
question — "is there a deterministic signal available for this?" — at every subsequent
capability. For design polish, the honest answer is no. There is no compiler API, no DOM
measurement, no geometric threshold that tells you whether a layout "feels" balanced. That
absence of a deterministic alternative is the entire justification for reaching for an
LLM here, and the engine's own code enforces the resulting boundary in several concrete,
checkable ways, covered below.

This also means Design Review is architecturally unlike every other engine in one
specific, important sense: its output is never fed back into the deterministic type
system. It consumes the pipeline's evidence (`RunCapture[]`, `VerifiedRepair[]`) but never
produces a `DetectedIssue`, never joins an `IssueGroup` the way a real defect does, and is
never "verified" against a detector the way a `ProposedPatch` is. There is no detector for
"this looks better" — see [12-types.md](12-types.md) for the full deterministic type
graph this engine deliberately sits outside of, and the "Architecturally separate" section
below for exactly where that boundary is enforced in code.

## The `AiProvider` abstraction

The engine never talks to a vendor SDK directly. Every AI call — both of them, in the
whole product — goes through one interface, defined in
`core/src/engines/designReview/providers/types.ts`:

```ts
export interface AiProvider {
  readonly id: AiProviderId;
  readonly model: string;
  generateText(params: AiGenerateParams, onTextDelta?: (delta: string) => void): Promise<string>;
}
```

with

```ts
export interface AiGenerateParams {
  readonly prompt: string;
  readonly images: readonly AiImageInput[];
  readonly maxTokens: number;
}

export interface AiImageInput {
  readonly mediaType: 'image/png';
  readonly base64Data: string;
}
```

One method. It accepts a prompt, an array of PNG-only images (locked to `'image/png'` at
the type level — the same format the Screenshot engine always produces, so no conversion
step exists anywhere in this path), and a token budget. It returns the full accumulated
response as a `Promise<string>`, and *optionally* streams incremental text deltas through
an `onTextDelta` callback as they genuinely arrive from the model. Streaming is additive,
not a replacement for the return value — every provider implementation must both call
`onTextDelta` per chunk *and* accumulate into the final resolved string. The interface's
own doc comment states the anti-fabrication intent directly:

> "One real, provider-backed capability: generate text from a prompt plus images,
> streaming incremental text deltas as they genuinely arrive (never a fabricated typing
> animation — see Additional Product Requirement #9 from the v1 handoff, unchanged in
> spirit here). Every provider implementation wraps its own SDK's streaming API to satisfy
> this exact same shape."

Why an interface at all, rather than calling Anthropic's SDK directly the way the engine
originally did? The `index.ts` header comment states the v2 rationale explicitly:

> "v2: takes an AiProvider explicitly rather than loading Anthropic config internally —
> which provider (and which of the user's own API keys) to use is a Settings/BYOK concern
> the web layer resolves; this engine has no opinion on where the provider came from, only
> that it satisfies the generic interface."

This is the seam that makes Bring-Your-Own-Key possible at all (full storage/encryption
detail lives in [26-byok.md](26-byok.md), not here): the engine package (`core/`) never
imports a vendor SDK's config, never reads an environment variable for a key, and never
persists a credential. It receives an already-constructed `AiProvider` object as a plain
function argument, uses it for exactly the duration of one `runDesignReview` call, and has
no opinion about — and no code path that could even inspect — where that object's
credentials came from. The web layer (`web/lib/aiSettings.ts`'s `resolveAiProvider()`)
owns that resolution entirely, whether from an encrypted Settings-page record or an
environment-variable fallback.

### The four concrete providers

```mermaid
classDiagram
    class AiProvider {
        <<interface>>
        +id: AiProviderId
        +model: string
        +generateText(params, onTextDelta?) Promise~string~
    }

    class anthropicProvider {
        createAnthropicProvider(apiKey, model?)
        testAnthropicConnection(apiKey, model?)
        DEFAULT_MODEL = "claude-sonnet-5"
    }
    class geminiProvider {
        createGeminiProvider(apiKey, model?)
        testGeminiConnection(apiKey, model?)
        DEFAULT_MODEL = "gemini-2.5-flash"
    }
    class openaiCompatibleProvider {
        createOpenAiCompatibleProvider(apiKey, options, model?)
        testOpenAiCompatibleConnection(apiKey, options, model?)
    }
    class openaiProvider {
        createOpenAiProvider(apiKey, model?)
        DEFAULT_MODEL = "gpt-4.1-mini"
    }
    class openrouterProvider {
        createOpenRouterProvider(apiKey, model?)
        BASE_URL = "https://openrouter.ai/api/v1"
        DEFAULT_MODEL = "openai/gpt-4o-mini"
    }

    AiProvider <|.. anthropicProvider : implements
    AiProvider <|.. geminiProvider : implements
    AiProvider <|.. openaiCompatibleProvider : implements
    openaiProvider ..> openaiCompatibleProvider : delegates to\n(id "openai", no baseURL)
    openrouterProvider ..> openaiCompatibleProvider : delegates to\n(id "openrouter", baseURL override)

    class createAiProvider {
        <<factory>>
        switch(config.provider)
    }
    createAiProvider ..> anthropicProvider
    createAiProvider ..> geminiProvider
    createAiProvider ..> openaiProvider
    createAiProvider ..> openrouterProvider
```

**`anthropicProvider.ts`** — the original (v1) implementation, "now behind the generic
`AiProvider` interface instead of being called directly," per its own comment — this line
is itself a piece of product history: Design Review originally called Anthropic's SDK
directly and hardcoded, and v2 retrofitted the abstraction around it while adding the
other three. `DEFAULT_MODEL = 'claude-sonnet-5'`. Uses `@anthropic-ai/sdk`'s
`client.messages.stream(...)`, placing image content blocks *before* the text block,
listening to the SDK's own `stream.on('text', delta => ...)` event, and awaiting
`stream.finalMessage()` before resolving.

**`geminiProvider.ts`** — positioned in its own comment as "the recommended default (Part
4 of the v2 handoff): Gemini's free tier is generous enough for demonstrations, so it's
the path a first-time user hits with the least friction." `DEFAULT_MODEL =
'gemini-2.5-flash'`. Uses `@google/generative-ai`'s `generateContentStream(...)`, mapping
images to `inlineData` parts, iterating `for await (const chunk of result.stream)` and
calling `chunk.text()` per chunk.

**`openaiProvider.ts`** — a thin specialization with no SDK calls of its own.
`DEFAULT_MODEL = 'gpt-4.1-mini'`. `createOpenAiProvider` is a one-line call into
`createOpenAiCompatibleProvider(apiKey, { id: 'openai', defaultModel: DEFAULT_MODEL },
model)`, passing no `baseURL` — the shared implementation falls through to the `openai`
SDK's own default endpoint.

**`openrouterProvider.ts`** — equally thin. `BASE_URL =
'https://openrouter.ai/api/v1'`, `DEFAULT_MODEL = 'openai/gpt-4o-mini'` (note the
OpenRouter-style `vendor/model` naming, distinct from OpenAI's own bare model names,
because OpenRouter multiplexes many vendors behind one API and needs the prefix to
disambiguate). `createOpenRouterProvider` calls the identical
`createOpenAiCompatibleProvider(apiKey, { id: 'openrouter', baseURL: BASE_URL,
defaultModel: DEFAULT_MODEL }, model)`.

### Why OpenAI and OpenRouter share one implementation

`openaiCompatibleProvider.ts` is the reason `openaiProvider.ts` and
`openrouterProvider.ts` are each barely more than a dozen lines. Its own header comment
states the mechanism directly:

> "Shared implementation for both OpenAI and OpenRouter — OpenRouter deliberately exposes
> an OpenAI-compatible Chat Completions API, so one real implementation covers both; only
> the base URL, default model, and provider id differ."

OpenRouter's product *is* an OpenAI-Chat-Completions-shaped proxy in front of many
different vendors' models — it accepts the same request shape the `openai` npm package's
client sends, so rather than writing a second, near-duplicate SDK wrapper, the codebase
writes exactly one implementation parameterized by an options object:

```ts
interface OpenAiCompatibleOptions {
  readonly id: Extract<AiProviderId, 'openai' | 'openrouter'>;
  readonly baseURL?: string;
  readonly defaultModel: string;
}
```

The `Extract<...>` narrowing is itself worth noticing: even though `AiProviderId` has four
members, this options type can only ever be constructed with `'openai'` or `'openrouter'`
— `'gemini'`/`'anthropic'` cannot be (mis)routed through this shared code path, and the
compiler enforces it, not a runtime check. `createOpenAiCompatibleProvider` builds an
`OpenAI` client via `new OpenAI({ apiKey, baseURL })` (the official `openai` package
supports overriding `baseURL` for exactly this proxy use case), calls
`client.chat.completions.create({ ..., stream: true, messages: [{ role: 'user', content:
toContentParts(params) }] })`, and reads `chunk.choices[0]?.delta?.content` per streamed
chunk. Notably, content ordering differs from the other two providers here: `toContentParts`
puts the text block *first*, then the images — Anthropic and Gemini both put images first.
The net result: OpenRouter carries **zero duplicated request/stream-parsing logic** — its
entire per-provider surface area is the `baseURL` + `defaultModel` + `id` object shown
above.

### The factory and how to add a fifth provider

`providers/index.ts` is the single dispatch point over `AiProviderId`, described in its
own comment as "the one place that dispatches on AiProviderId. Adding a future provider
means one new file plus one new case here, nothing else in designReview/ changes." It
exports two functions:

- `createAiProvider(config: ProviderConfig): AiProvider` — an exhaustive `switch` with no
  `default` clause, so TypeScript itself enforces that every member of `AiProviderId` is
  handled.
- `testProviderConnection(config: ProviderConfig): Promise<void>` — the parallel switch
  backing the Settings page's "Test Connection" button, described as "a minimal, cheap
  real call against the provider itself... resolves on success; throws the provider's own
  real rejection otherwise, never a fabricated pass."

To add a fifth provider: (1) add its id to `AiProviderId`, `AI_PROVIDER_IDS`, and
`AI_PROVIDER_LABELS` in `providers/types.ts`; (2) write one new file,
`providers/xProvider.ts`, exporting `createXProvider(apiKey, model?): AiProvider` and
`testXConnection(apiKey, model?): Promise<void>` — if the vendor exposes an
OpenAI-compatible Chat Completions API, reuse `openaiCompatibleProvider.ts` instead of
writing a new SDK wrapper at all, the same way OpenRouter does; (3) add one `case` to each
`switch` in `providers/index.ts`. Nothing in `designReview/index.ts`,
`implement.ts`, or `patchGeneration.ts` needs to change — none of them import a vendor SDK
or know how many providers exist.

Two error types are declared alongside the interface — `ProviderAuthError` (a key
rejected by the provider itself) and `MissingProviderConfigError` ("No AI provider has
been configured.", explicitly "plain product language... never an environment variable
name"). Neither is actually thrown anywhere in the four provider files or the factory —
providers let the underlying SDK's own rejection propagate un-wrapped, and the web layer's
actual "no provider" handling checks `resolveAiProvider() === undefined` directly rather
than catching `MissingProviderConfigError`. Both classes achieve their stated intent
through a different mechanism than the one their own doc comments describe; they read as
declared-but-not-yet-wired scaffolding rather than dead code, since the behavior they
describe is genuinely implemented elsewhere.

## The five categories — and a real discrepancy worth flagging

`core/src/engines/designReview/types.ts` defines the category vocabulary:

```ts
export type DesignReviewCategory =
  | 'spacing'
  | 'typography'
  | 'hierarchy'
  | 'consistency'
  | 'visual-balance';

export const DESIGN_REVIEW_CATEGORIES: readonly DesignReviewCategory[] = [
  'spacing',
  'typography',
  'hierarchy',
  'consistency',
  'visual-balance',
];
```

commented as "Every category a real review walks through, in the fixed order they're
actually reviewed" — and that ordering is authoritative, not just descriptive: it is the
literal iteration order `runDesignReview`'s loop uses. Each id maps to a display label via
`CATEGORY_LABELS` in `index.ts`:

| Category id | Label sent to the model | What it evaluates |
|---|---|---|
| `spacing` | "Spacing" | Spacing-related visual/UX issues, exclusively |
| `typography` | "Typography" | Typography-related visual/UX issues, exclusively |
| `hierarchy` | "Visual Hierarchy" | Visual hierarchy issues, exclusively |
| `consistency` | "Consistency" | Consistency issues, exclusively |
| `visual-balance` | "Visual Balance" | Visual balance issues, exclusively |

**This handbook's own standard is "never guess, never invent," so the following is stated
plainly rather than smoothed over:** `runDesignReview`'s own doc comment describes "five
discrete, real provider calls, one per category" as though each category had its own
implementation, and the repository contains a directory,
`core/src/engines/designReview/categories/`, whose name strongly implies a per-category
file split. On disk, that directory is **empty** — it contains no files at all. There is
no `categories/spacing.ts`, no `categories/typography.ts`, nothing. What actually
implements all five categories is a single parameterized function,
`buildPrompt(category: DesignReviewCategory, verifiedRepairs)`, living inline in
`index.ts`, whose only category-specific behavior is substituting the display label into
one shared template:

```
You are an expert product design reviewer examining a web application's real, live-captured screenshots (attached). Focus EXCLUSIVELY on ${label} — do not comment on anything outside this category, and do not re-flag anything already deterministically fixed: ${alreadyFixedSummary(verifiedRepairs)}.

Think through your observations briefly in plain prose first. Then, as the very last part of your response, output a single fenced ```json code block containing a JSON array of 0-3 genuine recommendations, each shaped exactly as:
{ "title": string, "description": string, "reasoning": string, "affectedComponent": string | null, "severity": "low" | "medium" | "high" }

If you find no genuine ${label} issue worth a human's attention, output an empty array. Never fabricate an issue to fill space — this is a real design review, not a chatbot's opinion.
```

Parsing is equally shared: `extractJsonArray` and `toRecommendations` in `index.ts` are
identical, generic functions run once per category, with no category-specific validation
or scoring logic anywhere. The only thing that varies per category, functionally, is the
one substituted word in the prompt and, downstream, whatever the model itself infers
"Spacing" versus "Typography" means from that word alone.

This is a real gap between what the code's own comments claim and what's actually on
disk, and it should be read as one of two things, not silently resolved either way: either
`categories/` is a stale scaffold left over from an earlier or planned
per-category-file architecture that was never filled in (the more likely explanation,
given how cleanly the single `buildPrompt` function already covers everything the
directory's name implies), or it is a packaging/checkout gap where files that exist
elsewhere failed to land in this working tree. Either way, "the categories" as a *concept*
are entirely real — `DESIGN_REVIEW_CATEGORIES`, the fixed five-category loop, and the
five genuinely separate, sequential provider calls it drives all exist and behave exactly
as documented — but "the categories directory" as a set of five separate implementation
files does not currently exist. A future engineer who finds this directory should either
delete it (if the single-function design is intentional and staying) or actually populate
it (if a real per-category split is wanted) — leaving an empty, misleadingly-named
directory in place is worse than either.

**How to add a sixth category**, given the actual (single-function) architecture: add the
id to the `DesignReviewCategory` union and `DESIGN_REVIEW_CATEGORIES` array in `types.ts`,
and add its display label to `CATEGORY_LABELS` in `index.ts`. Nothing else changes —
prompt construction, JSON parsing, event emission, and recommendation validation are all
already generic over category.

One more minor, related note: `types.ts` also exports `AlreadyFixedIssueType =
DetectedIssue['type']`, commented as the set of "`DetectedIssue` types Design Review
should treat as already handled." A search across the engine finds no reference to this
alias outside its own declaration — it is exported but unused, a vestige worth flagging
alongside the `categories/` gap rather than a functioning part of the anti-re-flagging
mechanism (that mechanism is actually implemented by `alreadyFixedSummary`, described
next, which works from `VerifiedRepair[]` directly and never touches this type).

### `runDesignReview` — the actual control flow

The exported entrypoint, `runDesignReview(captures, verifiedRepairs, provider, onEvent?)`,
carries its own doc comment describing the whole design intent in one paragraph:

> "Runs the Design Review Engine: five discrete, real provider calls, one per category, in
> a fixed order — never one call covering all categories at once, so the product's
> progress reporting is genuine, not fabricated. Emits a real event (via `onEvent`) before
> and after each category, plus real streamed reasoning deltas as they arrive from the
> model (Additional Product Requirement #9) — never a simulated delay or fake percentage."

Concretely:

1. `pickReviewCaptures(captures)` filters to `capture.viewport === 'desktop'` only,
   commented "Desktop viewport only, one capture per route — enough visual context per
   category call without resending every capture five times." Mobile-viewport screenshots
   are never sent to the AI for design review.
2. `images = reviewCaptures.map(...)` base64-encodes every desktop screenshot **once**,
   before the category loop begins — reused across all five calls, not re-read from disk
   per category.
3. A plain `for...of` loop over `DESIGN_REVIEW_CATEGORIES`, strictly sequential — never
   `Promise.all`, never parallelized. This is what makes the five separate
   `started`/`completed` progress events genuine rather than a single call artificially
   sliced into five fake steps.
4. Per category: emit `{ category, status: 'started' }`, then call
   `provider.generateText({ prompt: buildPrompt(category, verifiedRepairs), images,
   maxTokens: 1024 }, delta => onEvent?.({ category, status: 'started', reasoningDelta:
   delta }))`. Note the streaming callback re-emits `status: 'started'` on every delta,
   never `'completed'` mid-stream — matching `DesignReviewCategoryEvent`'s own field
   comment that `reasoningDelta` is "Present only on 'started'-phase progress ticks."
5. On success: `toRecommendations(category, extractJsonArray(responseText))`, appended to
   the running list, then `{ category, status: 'completed', recommendationCount }`.
6. On a thrown error (a provider auth failure, a network error, anything): `{ category,
   status: 'failed', errorMessage }` is emitted and the loop **continues to the next
   category** — the `try/catch` is per-iteration, so one category's failure never aborts
   the rest of the review.
7. Returns the full accumulated `DesignRecommendation[]` once all five categories have
   completed or failed.

`maxTokens: 1024` is fixed for every category call — kept low because at most 0-3 short
recommendation objects are expected per category — versus `4096` for the separate
code-generation call in `patchGeneration.ts`, covered next.

`extractJsonArray` degrades silently and non-throwingly: if the response has no fenced
` ```json ` block, or the block doesn't parse, or the parsed value isn't an array, it
returns `[]`. `toRecommendations` requires `title`, `description`, and `reasoning` to all
be strings or the individual item is skipped (`continue`) rather than the whole category
call being discarded; `severity` defaults to `'low'` if not exactly one of the three valid
literals; the prompt's `affectedComponent: string | null` becomes `undefined` unless the
model actually supplied a string. Every recommendation gets a fresh `id: randomUUID()` —
IDs are always generated locally, never trusted from the model's own output.

## From opinion to code: `patchGeneration.ts` and `implement.ts`

A `DesignRecommendation` produced above is, by itself, just an opinion — title,
description, reasoning, an optional affected component name, a severity. Turning one
recommendation a user explicitly clicks "Implement" on into a real code change is a
second, distinct flow, and its own files are explicit that this is the *only* other real
AI call site in the product.

### `patchGeneration.ts` — the second and last AI call

Header comment, quoted in full because every clause narrows the scope deliberately:

> "The second and last real AI call in the whole pipeline: turning one subjective
> DesignRecommendation into an actual code change. Design Review's five category calls
> only ever produce an *opinion*; this is the distinct step where a model is asked to
> *write code* — scoped to exactly one already-reviewed recommendation the user explicitly
> clicked 'Implement' on, never invoked automatically for every recommendation a run
> produces. Provider-agnostic since v2 (BYOK)."

`generatePatchContent(recommendation, filePath, currentContent, provider): Promise<string
| null>` builds a prompt asking the model to rewrite the *entire* file:

```
You are an expert React/TypeScript/Tailwind engineer implementing a specific, already-approved design recommendation in a real codebase.

Recommendation: "${recommendation.title}"
Description: ${recommendation.description}
Reasoning: ${recommendation.reasoning}

The affected file is ${filePath}. Its current, complete content is:

```tsx
${currentContent}
```

Make the minimal, surgical change needed to address the recommendation above. Preserve every other line, all existing behavior, imports, and formatting exactly as-is except where the change requires otherwise. Do not refactor unrelated code.

Respond with ONLY the complete, new file content in a single fenced ```tsx code block — no prose before or after, no explanation, just the full new file.
```

Notice what this deliberately avoids asking for: a diff. The model is asked to emit the
entire new file content, never diff/patch syntax — the diff itself is computed
deterministically afterward. This call passes `images: []` — despite `AiGenerateParams`
supporting images, the code-writing step is text-only; it never sees a screenshot, only
the recommendation's own text and the current file content. No streaming callback is
wired to this call either — unlike the category calls, `implement.ts`'s caller just awaits
the full string. `extractFencedContent` pulls the first ` ```tsx `/` ```ts `/` ```jsx `/`
```js `/unlabeled fenced block via regex; if none is found, `generatePatchContent`
resolves `null` — described in its own comment as "a real, honestly-reported failure —
never a fabricated fallback edit."

### `implement.ts` — reuse, not reinvention

`implementRecommendation`'s header comment states plainly what machinery this flow reuses,
and it is worth quoting at length because it directly answers whether Design Review has
its own worktree/build infrastructure or borrows Repair's:

> "The 'Implement' flow (v1 productization, Phase 4): turns one already-reviewed
> DesignRecommendation into a real, structurally-checked, build-verified code change — the
> first real producer of Repair's long-dormant 'ai-generated' ProposedPatch strategy...
> Reuse, not reinvention: CodeIntelligence's own AST-based source index locates the
> affected component's real file... Repair's fileAccess/diffGeneration helpers compute the
> diff. Reviewer's now-real generic checks... evaluate the resulting patch exactly as they
> would any deterministic one. Verification's environment-provisioning submodule confirms
> the patched instance actually builds and renders — its detector-evaluation submodule is
> deliberately never invoked here, since no detector exists for 'this spacing looks
> better'; that judgment stays with the human who clicks Implement in the first place."

Concretely, **it reuses Repair's worktree machinery wholesale — there is no
Design-Review-specific provisioning code anywhere**: `readRepoFile` and
`generateUnifiedDiff` are imported directly from `../repair/fileAccess.js` and
`../repair/diffGeneration.js`; `reviewPatch` comes from `../repair/reviewer.js`;
environment provisioning — the actual `git worktree`, `npm install`, and dev-server cycle
— comes from `../verification/environment/provisionEnvironment.js`, the identical module
every deterministic strategy's `ProposedPatch` goes through in
[09-pipeline.md](09-pipeline.md)'s per-group loop. `provisionEnvironment(patch)` is called
with a `ProposedPatch` shaped exactly like any deterministic strategy's output — same
interface, same downstream machinery, no special-casing.

The flow, step by step (`ImplementOutcome` is a discriminated union covering every
terminal state):

1. If the recommendation has no `affectedComponent`, or `locateComponent()` can't find a
   matching component in Code Intelligence's real AST-based source index, return
   `'no-code-location'`. `locateComponent` builds a `CodeLocation` with
   `resolutionMethod: 'ast'` and `confidence: 1.0` — commented "An exact name match
   against the real source index — deterministic, no ambiguity to hedge." This is a
   distinct confidence concept from the patch's own confidence, covered next: *finding*
   the component is fully deterministic and fully confident; *writing* the patch content
   is not.
2. `readRepoFile(targetFile)` reads the real current content; `generatePatchContent(...)`
   makes the one AI call described above. A `null` result (no parseable code block)
   returns `'patch-generation-failed'`.
3. `generateUnifiedDiff(targetFile, originalContent, newContent)` computes the diff
   deterministically. An empty diff (the model's proposed content is byte-identical to
   the current file) returns `'no-op'`.
4. A `ProposedPatch` is assembled: `{ diff, targetFile, explanation:
   recommendation.description, rootCauseFlag: true, strategy: 'ai-generated', confidence:
   AI_GENERATED_CONFIDENCE }`.
5. A synthetic `IssueGroup` is built (`buildSyntheticGroup`) so the patch can flow through
   Repair/Reviewer machinery that expects one — with a deliberately empty `issueIds: []`
   (there is honestly no `DetectedIssue` underlying a subjective recommendation) and an
   `observationSummary` derived from which desktop baseline captures Design Review
   actually reviewed, never fabricated.
6. `reviewPatch(patch, group)` — Repair's real Reviewer, unmodified, running its full
   registry of structural checks against this patch exactly as it would any deterministic
   one. A rejection returns `'review-rejected'`.
7. `provisionEnvironment(patch)` — the real worktree/build cycle. A provisioning failure
   returns `'environment-error'`.
8. On success, inside a `try { ... } finally { await provisioning.cleanup(); }` block:
   `captureRoutesAndViewports` (the Screenshot engine, unmodified) re-captures the
   affected routes against the patched instance; the desktop capture is matched against
   the corresponding baseline capture; the outcome resolves to `'implemented'` with both
   `beforeScreenshot` and `afterScreenshot` paths and an explanation string that states
   the scope boundary explicitly: "A real, patched instance was provisioned and rendered
   successfully for this AI-generated change... No automated detector evaluates a
   subjective design recommendation — review the before/after evidence directly before
   deciding whether to open a Pull Request."

The `finally` block guarantees `provisioning.cleanup()` always runs, success or failure —
locked in by a test where a rejected screenshot capture still results in cleanup being
called exactly once, even though the rejection itself propagates uncaught out of
`implementRecommendation` (it is not converted into an `ImplementOutcome` at this layer;
`web/lib/implement.ts` catches it into an `ImplementRecord` `error` status instead).

### `AI_GENERATED_CONFIDENCE` — an honest, fixed number

```ts
const AI_GENERATED_CONFIDENCE = 0.5;
```

with a rationale comment that is itself a small architecture lesson:

> "A fixed, honestly-labeled confidence for every ai-generated patch (Milestone 7's
> ProposedPatch.confidence contract): unlike a deterministic strategy's provably-correct
> 1.0, an AI-authored change carries no such guarantee. This is not a measurement of this
> specific patch's quality — Reviewer's structural checks and Verification's build/render
> check are what actually gate whether it proceeds — it exists only so the field is never
> left claiming a certainty this path cannot back up."

Every AI-generated patch reports exactly `0.5`, regardless of what it actually changed —
it is a category label ("this is not deterministic"), never a computed score. See
[12-types.md](12-types.md)'s treatment of `ProposedPatch.strategy` for the corresponding
deterministic-side story: `'ai-generated'` has existed as a typed seam on `ProposedPatch`
since Milestone 7, long before this engine gave it a real producer — Implement is,
verbatim, "the first real producer of Repair's long-dormant 'ai-generated' ProposedPatch
strategy."

## Streaming to the UI

The engine itself only knows about `DesignReviewSubscriber`, an `(event:
DesignReviewCategoryEvent) => void` callback passed into `runDesignReview`. It has no
concept of HTTP, Server-Sent Events, or a browser. The web layer bridges this: `startDesignReview()` (`web/lib/designReview.ts`) wires
`onEvent` to `recordDesignReviewEvent(runId, event)` against an in-process,
`globalThis`-anchored registry, `designReviewRegistry.ts`, which the SSE route
(`/api/analyze/[runId]/design-review/stream`) subscribes to and forwards over the wire.
Full detail on that registry, the SSE wire format, and the Progress Panel that consumes it
belongs to [23-ui-architecture.md](23-ui-architecture.md) and [24-api.md](24-api.md) — the
one fact worth stating here is that the registry is keyed by `runId`, one entry per run
covering all five categories together, and it is the sole consumer standing between this
engine's real events and what a developer sees scroll by live in the browser.

## Error handling

Two distinct failure surfaces exist, and the engine treats them differently on purpose:

**A malformed or unexpected AI response** (no fenced JSON block, unparseable JSON, JSON
that isn't an array, an item missing a required string field) is never an exception. It is
absorbed silently by `extractJsonArray`/`toRecommendations` into either an empty array or
a partially-filled one — a category call that produces garbage simply contributes zero (or
fewer) recommendations, and the category itself still reports `status: 'completed'`, not
`'failed'`. This matches the anti-fabrication instruction baked directly into the prompt
itself ("Never fabricate an issue to fill space — this is a real design review, not a
chatbot's opinion") with a matching non-fabrication instinct in the parser: garbage input
degrades to nothing, never to an invented recommendation.

**A provider-level error** (an auth rejection, a network failure, a rate limit) *is* a
real thrown exception, and it is caught per-category inside `runDesignReview`'s loop,
converted to `{ category, status: 'failed', errorMessage }`, and the loop moves on to the
next category — one category's outage never aborts the whole review. If something more
fundamental goes wrong outside that per-category try/catch (the overall `runDesignReview`
promise itself rejects), `web/lib/designReview.ts`'s `.catch()` still resolves the run to
a clean terminal state (`designReviewStatus: 'complete'`, `designRecommendations: []`,
`designReviewError` set to the message) rather than leaving the run stuck at `'running'`
forever — the same "never leave an ambiguous state" instinct
[13-engineering-philosophy.md](13-engineering-philosophy.md)'s Value 4 describes for the
rest of the product.

If no AI provider is configured at all, the engine is never even called — `resolveAiProvider()`
returning `undefined` is checked before any engine call, in both `startDesignReview()` and
`runImplement()`, and both persist an honest terminal state describing exactly that
("No AI provider has been configured. Connect one from Settings to run Design Review.")
without a single fabricated progress event. See [26-byok.md](26-byok.md) for the full
credential-resolution and degradation story.

## Testing

`core/tests/engines/designReview/implement.test.ts` mocks exactly three impure/slow
dependencies — `generatePatchContent`, `provisionEnvironment`, and
`captureRoutesAndViewports` — and deliberately leaves everything else real: AST-based
component lookup, diffing, and Reviewer's structural checks all run for real against a
real fixture file, `playground/src/components/ProductCard.tsx`. Test groups:

1. **Locating the affected component** — no `affectedComponent` on the recommendation
   yields `'no-code-location'`; a component name that doesn't exist in the real source
   index also yields `'no-code-location'`.
2. **Patch generation** — a `null` result from the mocked `generatePatchContent` yields
   `'patch-generation-failed'` and asserts `provisionEnvironment` was never called (fails
   fast, before any provisioning cost is paid); content identical to the current file
   yields `'no-op'`, with the same never-provisioned assertion.
3. **Review + provisioning** — using a real, minimally patched `ProductCard.tsx`
   (`className="p-4"` → `className="p-6"`): a mocked provisioning failure yields
   `'environment-error'` while confirming `review.approved === true` (Reviewer's real
   structural checks genuinely pass this minimal diff) and that the failure detail
   propagates through; a full happy path yields `'implemented'` with the correct
   before/after screenshot paths, an empty `group.issueIds`, `affectedViewports: ['desktop']`,
   and `cleanup` called exactly once; a rejected capture call still results in `cleanup`
   being called exactly once even though the outer promise rejects — locking in the
   `try/finally` teardown guarantee stated in the file's own header comment.

`core/tests/engines/designReview/providers/index.test.ts` locks in the factory's dispatch
and each provider's default-model resolution, explicitly *without* making any real network
call — "Constructing a provider never makes a network call (each SDK client is lazy)."
Assertions: `gemini` → `id: 'gemini'`, `model: 'gemini-2.5-flash'`; `anthropic` → `id:
'anthropic'`, `model: 'claude-sonnet-5'`; `openai` → `id: 'openai'`, `model:
'gpt-4.1-mini'`; `openrouter` → `id: 'openrouter'`, `model: 'openai/gpt-4o-mini'`; and an
explicit `model` override on `ProviderConfig` is honored end-to-end. This suite is the
ground truth pinning every default-model string quoted in this chapter — they are
asserted, not merely read from source.

## Why this is architecturally separate from the deterministic pipeline

It is worth stating as an explicit, deliberate scope boundary rather than leaving it
implicit: Design Review consumes the same evidence the deterministic pipeline produces
(`RunCapture[]`, the run's `VerifiedRepair[]`, so it can avoid re-flagging what's already
fixed) but it never feeds back into any deterministic type. A `DesignRecommendation` is
never a `DetectedIssue`. It is never grouped into a real `IssueGroup` the way genuine
defects are (the synthetic `IssueGroup` `implementRecommendation` builds exists only to
satisfy Repair/Reviewer's function signatures, and its own comment is explicit that its
`issueIds` is honestly empty). And critically, an Implement outcome is never "verified"
the way a repair is: Verification's detector-evaluation submodule — the part that actually
confirms a specific defect is gone — is deliberately never invoked for it, only the
environment-provisioning submodule (does the patched instance build and render at all).
This is not an oversight; it's stated three separate times across the codebase's own
comments (the `implement.ts` header, `AI_GENERATED_CONFIDENCE`'s rationale, and the
`'implemented'` outcome's own explanation string), because there is no detector that could
verify a subjective design opinion the way `DetectorObservationResult` verifies an
objective one. The human reviewing the before/after screenshots and explicitly clicking
"Confirm & Create PR" *is* the verification step here — not a stand-in for one, the actual
one, because no automated alternative exists or could exist for this specific question.

## Limitations

- **Model non-determinism is explicitly accepted here, unlike everywhere else in the
  codebase.** The same screenshots reviewed twice can produce different recommendations —
  this is the one place in the whole system where that property is a designed-in
  trade-off rather than a defect to eliminate, because the underlying question ("could
  this look better?") has no single correct answer to be deterministic *about*.
- **Cost and latency.** Every Design Review run makes five real, sequential (never
  batched or parallelized) provider calls, each carrying the full set of desktop
  screenshots; an Implement action adds one more, larger call (`maxTokens: 4096` versus
  1024). Every one of these is a genuine, billed API call against whichever provider the
  user configured — there is no caching, no mocked "free" path in production use.
- **The `categories/` directory discrepancy**, described in full above, is a real
  documentation/implementation gap as found in this repository, not a stylistic nitpick:
  the directory's existence and name currently promise a per-category file architecture
  that isn't there. It should be resolved deliberately (delete the stale directory, or
  actually populate it) by whoever next touches this engine, rather than left to keep
  quietly implying a structure the code doesn't have.
- **`AlreadyFixedIssueType`** is exported from `types.ts` but never referenced anywhere
  else in the engine — a small dead-code vestige alongside the `categories/` gap, worth a
  future cleanup pass.
- **`ProviderAuthError` and `MissingProviderConfigError`** are declared, exported, and
  documented, but never actually thrown by any of the four provider implementations or the
  factory — the behaviors they describe are real (an SDK's own rejection propagates
  un-wrapped; the web layer checks `resolveAiProvider() === undefined` directly) but they
  achieve it without these specific classes ever being constructed in the code paths this
  handbook could locate.

## See also

- [03-problem-statement.md](03-problem-statement.md) — why naive AI-everywhere and
  AI-nowhere approaches both fail, and where the real dividing line sits.
- [04-system-overview.md](04-system-overview.md) — where Design Review sits relative to
  the rest of the system.
- [09-pipeline.md](09-pipeline.md) — the deterministic run this engine's input
  (`RunCapture[]`, `VerifiedRepair[]`) comes from, and where it stops before this engine
  begins.
- [12-types.md](12-types.md) — `ProposedPatch`, `VerifiedRepair`, and every other
  deterministic type this engine deliberately never joins.
- [13-engineering-philosophy.md](13-engineering-philosophy.md) — the codebase-wide value
  ("determinism by default; AI only where determinism is structurally impossible") this
  entire chapter is the one exception to.
- [23-ui-architecture.md](23-ui-architecture.md) — the Progress Panel and Results page
  that consume this engine's streamed events and recommendations.
- [24-api.md](24-api.md) — the actual HTTP/SSE routes: start, stream, implement,
  confirm-pr.
- [26-byok.md](26-byok.md) — full BYOK detail: encrypted storage, key resolution order,
  the Settings UI, and honest degradation with no provider configured.
- [32-security.md](32-security.md) — the broader threat model this engine's credential
  handling and AI-authored code changes fall under.
- [34-limitations.md](34-limitations.md) — the product-wide limitations list this
  chapter's own limitations section feeds into.
