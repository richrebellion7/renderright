import { describe, expect, it } from 'vitest';
import { checkNativePickerAvailability } from './nativeFolderPicker';

// Real platform, no mocking (this project's own discipline: real fs/git/platform checks
// over mocked ones wherever the real thing is cheap and deterministic to run). This only
// meaningfully exercises whichever platform CI/dev actually runs on — win32 and darwin
// are unconditionally available by design, so the assertion holds on any real machine
// running this test except a headless Linux box with no desktop, which is exactly the
// case this function exists to detect honestly rather than assert away.
describe('nativeFolderPicker — checkNativePickerAvailability (real platform)', () => {
  it('reports availability consistent with the actual current platform', () => {
    const result = checkNativePickerAvailability();
    if (process.platform === 'win32' || process.platform === 'darwin') {
      expect(result.available).toBe(true);
    } else {
      expect(typeof result.available).toBe('boolean');
      if (!result.available) expect(result.reason).toBeTruthy();
    }
  });
});
