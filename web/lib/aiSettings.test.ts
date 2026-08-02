import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { clearAiSettings, getAiSettingsStatus, loadAiSettings, saveAiSettings } from './aiSettings';

// aiSettings.ts's data directory is fixed relative to its own module location (not
// cwd-configurable — see its own header comment), so this test targets that same real
// path directly rather than trying to sandbox it. A distinct, obviously-fake test key
// is used throughout, and clearAiSettings() runs both before and after every test so a
// crash mid-test can never leave the real dev settings file polluted.
const WEB_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SETTINGS_FILE = join(WEB_ROOT, 'data', 'settings', 'ai-provider.json');

describe('aiSettings — save/load roundtrip (real AES-256-GCM, real fs)', () => {
  beforeEach(() => {
    process.env.SETTINGS_ENCRYPTION_KEY = 'test-only-encryption-key-do-not-reuse';
    clearAiSettings();
  });

  afterEach(() => {
    clearAiSettings();
    delete process.env.SETTINGS_ENCRYPTION_KEY;
  });

  it('round-trips a saved API key exactly, and never stores it in plaintext on disk', () => {
    expect(getAiSettingsStatus()).toEqual({ configured: false });

    saveAiSettings({ provider: 'gemini', apiKey: 'AIzaSy-real-looking-test-key-1234', model: 'gemini-2.5-flash' });

    const loaded = loadAiSettings();
    expect(loaded).toEqual({ provider: 'gemini', apiKey: 'AIzaSy-real-looking-test-key-1234', model: 'gemini-2.5-flash' });

    const status = getAiSettingsStatus();
    expect(status.configured).toBe(true);
    expect(status.provider).toBe('gemini');
    expect(status.apiKeyLastFour).toBe('1234');
    // The status view is the one thing ever sent to the browser — it must never leak
    // the real key, only its last 4 characters.
    expect(JSON.stringify(status)).not.toContain('AIzaSy-real-looking-test-key');

    expect(existsSync(SETTINGS_FILE)).toBe(true);
    const raw = readFileSync(SETTINGS_FILE, 'utf8');
    expect(raw).not.toContain('AIzaSy-real-looking-test-key');

    clearAiSettings();
    expect(getAiSettingsStatus()).toEqual({ configured: false });
  });

  it('treats a settings file that no longer decrypts under the current key as "not configured," not a crash', () => {
    saveAiSettings({ provider: 'anthropic', apiKey: 'sk-ant-test-only-key', model: undefined });

    // Simulate SETTINGS_ENCRYPTION_KEY having changed since the file was written —
    // exactly what happens if a self-hosted operator rotates it.
    process.env.SETTINGS_ENCRYPTION_KEY = 'a-completely-different-key';

    expect(loadAiSettings()).toBeUndefined();
    expect(getAiSettingsStatus()).toEqual({ configured: false });
  });
});
