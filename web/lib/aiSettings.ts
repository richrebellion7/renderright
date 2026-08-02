// Bring-Your-Own-AI settings (v2 productization, Part 4/5) — the user configures an AI
// provider entirely through the UI; nothing here ever surfaces an environment variable
// name to a human. Stored encrypted at rest in a single local JSON file (this project's
// established "no database, one JSON file" persistence pattern, extended — see
// runStore.ts's identical shape). This is honest self-hosted-tool security, not a
// substitute for a real secrets manager in true multi-tenant production — documented
// plainly in the deployment guide, never oversold here.
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createAiProvider, testProviderConnection } from '@renderright/core/dist/engines/designReview/providers/index.js';
import type { AiProvider, AiProviderId, ProviderConfig } from '@renderright/core/dist/engines/designReview/providers/types.js';

const WEB_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SETTINGS_DIR = join(WEB_ROOT, 'data', 'settings');
const SETTINGS_FILE = join(SETTINGS_DIR, 'ai-provider.json');
const KEY_FILE = join(SETTINGS_DIR, '.encryption-key');

export interface AiSettingsRecord {
  provider: AiProviderId;
  apiKey: string;
  model?: string;
}

/** Never send the raw key back to the browser — only enough to render "configured,
 * ending in ****1234" without ever re-displaying the secret itself. */
export interface AiSettingsStatus {
  configured: boolean;
  provider?: AiProviderId;
  model?: string;
  apiKeyLastFour?: string;
}

function ensureSettingsDir(): void {
  if (!existsSync(SETTINGS_DIR)) mkdirSync(SETTINGS_DIR, { recursive: true });
}

/**
 * The 32-byte AES key: a configured SETTINGS_ENCRYPTION_KEY (hashed to size) if present
 * — the right choice once this is deployed anywhere with real secret management —
 * otherwise a random key generated once and persisted locally, so a self-hosted,
 * single-user install works out of the box with no required setup step.
 */
function getEncryptionKey(): Buffer {
  const configured = process.env.SETTINGS_ENCRYPTION_KEY;
  if (configured) {
    return createHash('sha256').update(configured).digest();
  }
  ensureSettingsDir();
  if (existsSync(KEY_FILE)) {
    return Buffer.from(readFileSync(KEY_FILE, 'utf8'), 'hex');
  }
  const generated = randomBytes(32);
  writeFileSync(KEY_FILE, generated.toString('hex'), 'utf8');
  return generated;
}

function encrypt(plaintext: string): string {
  const key = getEncryptionKey();
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return [iv.toString('hex'), authTag.toString('hex'), encrypted.toString('hex')].join(':');
}

function decrypt(payload: string): string {
  const [ivHex, authTagHex, dataHex] = payload.split(':');
  const key = getEncryptionKey();
  const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(ivHex, 'hex'));
  decipher.setAuthTag(Buffer.from(authTagHex, 'hex'));
  const decrypted = Buffer.concat([decipher.update(Buffer.from(dataHex, 'hex')), decipher.final()]);
  return decrypted.toString('utf8');
}

interface StoredFile {
  provider: AiProviderId;
  model?: string;
  encryptedApiKey: string;
}

export function saveAiSettings(record: AiSettingsRecord): void {
  ensureSettingsDir();
  const stored: StoredFile = {
    provider: record.provider,
    model: record.model,
    encryptedApiKey: encrypt(record.apiKey),
  };
  writeFileSync(SETTINGS_FILE, JSON.stringify(stored, null, 2), 'utf8');
}

export function clearAiSettings(): void {
  if (existsSync(SETTINGS_FILE)) writeFileSync(SETTINGS_FILE, '', 'utf8');
}

/** Loads the real, decrypted API key — server-side only, never returned from an API route. */
export function loadAiSettings(): AiSettingsRecord | undefined {
  if (!existsSync(SETTINGS_FILE)) return undefined;
  const raw = readFileSync(SETTINGS_FILE, 'utf8').trim();
  if (!raw) return undefined;
  const stored = JSON.parse(raw) as StoredFile;
  try {
    return { provider: stored.provider, model: stored.model, apiKey: decrypt(stored.encryptedApiKey) };
  } catch {
    // A key rotated out from under an existing settings file (SETTINGS_ENCRYPTION_KEY
    // changed, or the generated key file was deleted) — treated the same as "not
    // configured" rather than crashing the app; the user just re-enters their key.
    return undefined;
  }
}

/** The API-safe view: never includes the real key. */
export function getAiSettingsStatus(): AiSettingsStatus {
  const settings = loadAiSettings();
  if (!settings) return { configured: false };
  return {
    configured: true,
    provider: settings.provider,
    model: settings.model,
    apiKeyLastFour: settings.apiKey.slice(-4),
  };
}

/** Resolves the real AiProvider to hand to core's Design Review / Implement flows, or
 * undefined if none is configured — env vars remain a supported fallback purely for
 * self-hosted/CLI convenience (never surfaced in any UI copy). */
export function resolveAiProvider(): AiProvider | undefined {
  const settings = loadAiSettings();
  if (settings) {
    return createAiProvider({ provider: settings.provider, apiKey: settings.apiKey, model: settings.model });
  }

  const envFallback = resolveProviderConfigFromEnv();
  return envFallback ? createAiProvider(envFallback) : undefined;
}

function resolveProviderConfigFromEnv(): ProviderConfig | undefined {
  if (process.env.GEMINI_API_KEY) return { provider: 'gemini', apiKey: process.env.GEMINI_API_KEY, model: process.env.GEMINI_MODEL };
  if (process.env.ANTHROPIC_API_KEY) return { provider: 'anthropic', apiKey: process.env.ANTHROPIC_API_KEY, model: process.env.ANTHROPIC_MODEL };
  if (process.env.OPENAI_API_KEY) return { provider: 'openai', apiKey: process.env.OPENAI_API_KEY, model: process.env.OPENAI_MODEL };
  if (process.env.OPENROUTER_API_KEY) return { provider: 'openrouter', apiKey: process.env.OPENROUTER_API_KEY, model: process.env.OPENROUTER_MODEL };
  return undefined;
}

export async function testAiSettingsConnection(record: AiSettingsRecord): Promise<{ ok: boolean; detail?: string }> {
  try {
    await testProviderConnection({ provider: record.provider, apiKey: record.apiKey, model: record.model });
    return { ok: true };
  } catch (error) {
    return { ok: false, detail: error instanceof Error ? error.message : String(error) };
  }
}
