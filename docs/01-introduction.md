# 01 — Introduction

## What RenderRight is

RenderRight is a deterministic visual-bug detection and repair pipeline for frontend web
applications, with one deliberately AI-driven subsystem layered on top of it. Given a
running web application (either your own machine's local dev server, or a real
GitHub-hosted repository plus its deployed site), RenderRight:

1. Captures real screenshots and real DOM geometry across multiple routes and viewports,
   using an actual headless browser (Playwright) against the actual running app — never a
   static analysis of source code alone.
2. Detects real visual defects (missing images, overflowing text, elements overlapping
   because they don't wrap) using deterministic geometry rules, not a vision model
   guessing from pixels.
3. Resolves each defect back to the exact file and line range in source code responsible
   for it, using the real TypeScript compiler API — not text search, not an LLM guessing
   at file locations.
4. Groups related observations into logical defects, detects conflicts between them, and
   decides a repair order — again deterministically, based on whether two observations
   resolved to the same source location.
5. Proposes a real patch (a real unified diff) for each defect, using a registry of
   deterministic repair strategies matched to the defect's structural shape.
6. Reviews the patch structurally before trusting it — checking the diff is
   well-formed, the target file matches the group, the patch's metadata is internally
   consistent.
7. Verifies the patch empirically: provisions a real, separately-running, patched copy
   of the application (a real `git worktree`, a real `npm install`, a real dev server on
   an alternate port) and re-runs the real detectors against it, rather than trusting the
   patch on faith or a static diff review alone.
8. Reports the outcome as a real GitHub Pull Request (if anything was verified) or a
   real GitHub Issue (if nothing was, but something is still worth reporting) — never a
   simulated or templated "would have opened a PR."

Separately from all of that — and this separation is the single most important
architectural fact about RenderRight, expanded on at length in
[13-engineering-philosophy.md](13-engineering-philosophy.md) — RenderRight has one
subsystem, **Design Review**, where a large language model is used deliberately, to
generate qualitative design-improvement suggestions (not defect fixes) that a human
reviews and can choose to implement. Every other stage listed above is 100%
deterministic: given the same input, it produces the same output, every time, with no
model call, no non-determinism, and no possibility of hallucination.

## What RenderRight is not

RenderRight does not "use AI to find and fix bugs" as a general claim — that framing is
actively wrong about seven of the eight pipeline stages above, and getting this
distinction right is treated as a first-class product and engineering value throughout
the codebase (see [13-engineering-philosophy.md](13-engineering-philosophy.md) for the
extended argument, grounded in a real architecture-review document,
[`repo-state.md`](repo-state.md), that reversed an earlier design decision to use an
LLM for exactly this kind of grouping once a deterministic alternative was proven to
work better).

RenderRight also does not run arbitrary, uploaded, untrusted code on shared
infrastructure. It has two distinct, deliberately separated execution environments —
**RenderRight Desktop** (self-hosted, analyzing your own local machine) and
**RenderRight Cloud** (hosted, analyzing a GitHub repository you own) — and the
boundary between them is a real, physical one (a cloud server cannot reach `localhost`
on your laptop), not a feature flag. This is covered in full in
[28-local-vs-cloud.md](28-local-vs-cloud.md).

## Who this handbook is for

A senior engineer who has never seen this codebase before, joining to maintain, extend,
debug, or defend it. This handbook assumes real software engineering competence (you
know what a state machine is, what a unified diff looks like, what OAuth accomplishes)
but assumes zero prior knowledge of RenderRight specifically.

## How to use this handbook to actually learn the system

Read chapters 01 through 13 in order first — they build a shared vocabulary and mental
model everything after them depends on. After that, the engine chapters (14–22) can be
read in any order, and the web-layer/deployment chapters (23–33) likewise. Keep
[12-types.md](12-types.md) and [36-glossary.md](36-glossary.md) open as references while
reading anything else — nearly every chapter refers back to a shared type or a term
defined there.
