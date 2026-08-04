# 26 — BYOK (Bring Your Own AI Key)

## Purpose

BYOK is how RenderRight obtains the one credential the entire product needs an AI
provider for: an API key for Design Review (see
[22-design-review-ai.md](22-design-review-ai.md)). `web/lib/aiSettings.ts`'s own header
comment is the canonical statement of the whole feature's security posture, worth
quoting in full:

> "Bring-Your-Own-AI settings — the user configures an AI provider entirely through the
> UI; nothing here ever surfaces an environment variable name to a human. Stored
> encrypted at rest in a single local JSON file (this project's established 'no
> database, one JSON file' persistence pattern, extended — see `runStore.ts`'s identical
> shape). This is honest self-hosted-tool security, not a substitute for a real secrets
> manager in true multi-tenant production — documented plainly in the deployment guide,
> never oversold here."

Two commitments are packed into that paragraph, and both hold throughout: the product
never exposes implementation details (env var names) to end users, and the security
model is described honestly rather than oversold.

## The user-facing flow

A user visits `/settings`, picks one of four providers (Gemini pre-selected as the
recommended default, for its generous free tier), pastes an API key obtained from that
provider's own console (a direct external link is offered per provider), optionally
overrides the default model, and can click "Test Connection" for a genuine, minimal,
real network call before committing anything (a real `'ping'` prompt with `max_tokens: 1`
or the Gemini-equivalent minimal request — never a simulated or cached success). "Save"
POSTs to `/api/settings/ai`, which calls `saveAiSettings()`.

## Encryption: AES-256-GCM, precisely

**Key derivation** — `getEncryptionKey()`, re-resolved fresh on every encrypt/decrypt
call (not cached in memory):

1. If `process.env.SETTINGS_ENCRYPTION_KEY` is set: `createHash('sha256').update(configured).digest()`
   — the raw env var string, of any length, is SHA-256-hashed once to a fixed 32-byte
   key. This is a simple hash-based derivation, **not** a proper password-based KDF
   (no PBKDF2/scrypt/Argon2, no salt, no iteration count, no memory-hardness) — an
   appropriate choice for "an operator already controls this secret" rather than "a
   human-memorable password," but worth naming precisely for a security-minded reader.
2. Otherwise: if a key file already exists at `web/data/settings/.encryption-key`, reads
   it (hex-encoded, 32 raw bytes). Otherwise generates `randomBytes(32)`, persists it to
   that file as a hex string, and returns it — a self-hosted, single-user install works
   with zero required setup, at the cost that this key file sits in **plaintext hex, on
   the same filesystem, right next to the encrypted settings it protects.**

**Encryption itself** — `encrypt(plaintext)`:

1. A fresh, random 12-byte (96-bit) IV per call — the correct, standard IV length for
   AES-256-GCM.
2. `createCipheriv('aes-256-gcm', key, iv)`, encrypts, retrieves the GCM auth tag.
3. Storage format: a single string, `ivHex:authTagHex:ciphertextHex` — three
   colon-separated hex segments.

Only `apiKey` is ever encrypted. `provider` and `model` are stored as plain JSON
alongside the encrypted blob — a deliberate scoping decision, since neither is a secret.

## What the browser ever sees

Never the raw key, at any point. `GET /api/settings/ai` returns
`AiSettingsStatus { configured, provider, model, apiKeyLastFour }` — only the last four
characters, enough for "connected, key ending in ****1234" UI copy. This is verified at
two levels by `aiSettings.test.ts`: neither the JSON'd status response *nor the raw
on-disk settings file* contains the plaintext key as a substring — a real assertion
against real ciphertext, not just an API-response redaction that could still leak the
key elsewhere.

## Precedence: UI settings over environment variables

`resolveAiProvider()`'s comment states the order directly: Settings-page configuration
(encrypted, per-install) **always takes precedence** over any infra-level environment
variable fallback (`GEMINI_API_KEY`, `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`,
`OPENROUTER_API_KEY`) when both exist. Env vars exist purely as a self-hosted/CI
convenience fallback and — per the header comment's own commitment — are never referenced
anywhere in the product's own UI copy.

## Key rotation and corruption: degrade honestly, never crash

If `SETTINGS_ENCRYPTION_KEY` changes after settings were saved (or the auto-generated
key file is deleted), `decrypt()` throws — a GCM authentication-tag mismatch, by
design, since AES-GCM is authenticated encryption and refuses to silently return garbage
plaintext. `loadAiSettings()` catches this specific failure and returns `undefined`,
treated identically to "never configured" rather than crashing the app or surfacing a
raw decryption error:

> "A key rotated out from under an existing settings file (`SETTINGS_ENCRYPTION_KEY`
> changed, or the generated key file was deleted) — treated the same as 'not
> configured' rather than crashing the app; the user just re-enters their key."

`aiSettings.test.ts` locks this in directly: it saves a record under one encryption key,
changes `process.env.SETTINGS_ENCRYPTION_KEY` mid-test (simulating a real operator
rotating the key), and asserts `loadAiSettings()` returns `undefined` and
`getAiSettingsStatus()` reports `{ configured: false }` — never a thrown exception.

## `core/`'s complete non-involvement in credential handling

The `core` package never persists, logs, reads an environment variable for, or has any
opinion about API keys. Every provider call in
[22-design-review-ai.md](22-design-review-ai.md) accepts an already-resolved
`AiProvider`/`ProviderConfig` object as a plain in-memory parameter, constructed
entirely by the web layer. This mirrors exactly how `core/src/engines/github`'s
`GithubConfigOverrides.token` works (see [21-github-engine.md](21-github-engine.md),
[27-oauth.md](27-oauth.md)) — every credential resolution and persistence
responsibility lives in `web/lib`, never inside the deterministic engine package.

## Honest security model summary, for a self-hoster

1. API keys are encrypted at rest with AES-256-GCM — never written in plaintext to the
   settings JSON.
2. If `SETTINGS_ENCRYPTION_KEY` isn't set, a random key is auto-generated and stored in
   cleartext next to the encrypted data — fine for a genuinely single-user,
   single-machine self-host; anyone with filesystem access to `web/data/settings/` can
   decrypt the key in this case. Setting `SETTINGS_ENCRYPTION_KEY` from a real secret
   store is the recommended hardening step for anything beyond a personal instance.
3. Nothing in the product ever displays a raw key back to the browser — only a
   four-character suffix.
4. Provider selection and connection testing both hit the real vendor APIs live —
   there is no simulated or cached "success," in either the Settings page's "Test
   Connection" flow or the real Design Review/Implement calls themselves.

## See also

[22-design-review-ai.md](22-design-review-ai.md), [23-ui-architecture.md](23-ui-architecture.md),
[24-api.md](24-api.md), [29-storage.md](29-storage.md), [32-security.md](32-security.md)
