// The server-spawned native OS folder dialog (Part 1, v5 handoff). Local Development
// mode only ever makes sense when the browser and the Node server share one machine
// (the self-hosted scenario this whole feature is for) — given that, the *correct* way
// to get a real native "Open Folder" dialog, with a real absolute path back, is to have
// the server itself pop a native dialog on its own desktop, exactly like an Electron app
// (VS Code) calls its OS's native picker directly rather than rendering one in the DOM.
// No browser API can do this: showDirectoryPicker()/<input webkitdirectory> both
// deliberately withhold real absolute paths from JavaScript, permanently, by design, in
// every browser — that's not a gap to work around, it's the security boundary that makes
// the web safe to browse untrusted sites with.
//
// This only works when the server process has a real graphical desktop session to open a
// window on. A headless cloud container (Railway, Fly.io) has no desktop at all — trying
// to spawn one there fails immediately and honestly, which is exactly why Local
// Development mode is meant to be unavailable on those deployments (see
// checkNativePickerAvailability, used to gate the mode itself, not just this one action).
import { execFile, execFileSync } from 'node:child_process';

export interface NativePickerAvailability {
  available: boolean;
  reason?: string;
}

function commandExists(command: string): boolean {
  try {
    const probe = process.platform === 'win32' ? 'where' : 'which';
    execFileSync(probe, [command], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

/** A cheap, non-invasive check (never opens a real dialog) used to decide whether Local
 * Development mode should even be offered on this deployment. */
export function checkNativePickerAvailability(): NativePickerAvailability {
  if (process.platform === 'win32') return { available: true };
  if (process.platform === 'darwin') return { available: true };
  if (process.platform === 'linux') {
    const hasDisplay = Boolean(process.env.DISPLAY || process.env.WAYLAND_DISPLAY);
    if (!hasDisplay) {
      return {
        available: false,
        reason: 'No graphical desktop session was detected on this machine (no DISPLAY/WAYLAND_DISPLAY).',
      };
    }
    if (!commandExists('zenity') && !commandExists('kdialog')) {
      return {
        available: false,
        reason: 'Neither zenity nor kdialog is installed — one is required to open a native folder picker on Linux.',
      };
    }
    return { available: true };
  }
  return { available: false, reason: `Unsupported platform: ${process.platform}` };
}

export interface NativeFolderPickerResult {
  cancelled: boolean;
  path?: string;
}

function runCommand(command: string, args: string[]): Promise<{ stdout: string; code: number }> {
  return new Promise((resolve, reject) => {
    execFile(command, args, { windowsHide: false }, (error, stdout) => {
      if (error && typeof (error as NodeJS.ErrnoException).code === 'string' && (error as NodeJS.ErrnoException).code === 'ENOENT') {
        reject(error);
        return;
      }
      // Non-zero exit is how every one of these tools reports "user cancelled" — not a
      // real failure, so it resolves rather than rejects.
      const code = error && typeof error.code === 'number' ? error.code : 0;
      resolve({ stdout: stdout.trim(), code });
    });
  });
}

const WINDOWS_PICKER_SCRIPT = `
Add-Type -AssemblyName System.Windows.Forms
$dialog = New-Object System.Windows.Forms.FolderBrowserDialog
$dialog.Description = 'Select your project folder'
$dialog.ShowNewFolderButton = $false
$result = $dialog.ShowDialog()
if ($result -eq [System.Windows.Forms.DialogResult]::OK) {
  Write-Output $dialog.SelectedPath
} else {
  Write-Output '__CANCELLED__'
}
`.trim();

/** Actually opens the native dialog and blocks until the user picks a folder or cancels.
 * Throws only when the required OS tool itself can't be launched (see
 * checkNativePickerAvailability for the cheap pre-check that should normally prevent
 * this from ever being called on an unsupported machine). */
export async function openNativeFolderPicker(): Promise<NativeFolderPickerResult> {
  if (process.platform === 'win32') {
    const { stdout } = await runCommand('powershell.exe', ['-NoProfile', '-STA', '-Command', WINDOWS_PICKER_SCRIPT]);
    if (!stdout || stdout === '__CANCELLED__') return { cancelled: true };
    return { cancelled: false, path: stdout };
  }

  if (process.platform === 'darwin') {
    const { stdout, code } = await runCommand('osascript', [
      '-e',
      'POSIX path of (choose folder with prompt "Select your project folder")',
    ]);
    if (code !== 0 || !stdout) return { cancelled: true };
    return { cancelled: false, path: stdout };
  }

  // linux
  const tool = commandExists('zenity') ? 'zenity' : 'kdialog';
  const args =
    tool === 'zenity'
      ? ['--file-selection', '--directory', '--title=Select your project folder']
      : ['--getexistingdirectory'];
  const { stdout, code } = await runCommand(tool, args);
  if (code !== 0 || !stdout) return { cancelled: true };
  return { cancelled: false, path: stdout };
}
