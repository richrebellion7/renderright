# 28 — Local vs. Cloud: The Two-Execution-Environment Architecture

This chapter documents the single most consequential product-and-architecture decision
in the web layer, and the one with the most instructive history: an earlier
implementation got this wrong in an understandable way, and the fix was not a better UI
— it was recognizing a real physical constraint and redesigning the product's own
framing around it.

## The constraint, stated precisely

**No browser API can hand a web page a real, absolute filesystem path.** This is not a
current limitation of any particular browser — it is a deliberate, permanent security
boundary present in every browser, by design: `showDirectoryPicker()` (the File System
Access API) and `<input type="file" webkitdirectory>` both withhold real absolute paths
from JavaScript on purpose. `web/lib/nativeFolderPicker.ts`'s own header comment states
this precisely:

> "No browser API can do this: `showDirectoryPicker()`/`<input webkitdirectory>` both
> deliberately withhold real absolute paths from JavaScript, permanently, by design, in
> every browser — that's not a gap to work around, it's the security boundary that
> makes the web safe to browse untrusted sites with."

A second, independent constraint compounds this: **a cloud-hosted server has no network
route to `localhost` on a developer's own laptop.** Even if a real absolute path
somehow reached a cloud server, that server could not read the file at that path (wrong
machine entirely) nor reach a `localhost` dev server URL the developer might enter (not
routable across the public internet). This is not a bug to fix — it's what "localhost"
means.

## Why an in-app filesystem browser was tried, and why it was wrong

An earlier implementation of Local Development mode worked around the first constraint
by having the *server* browse its own filesystem and present a directory tree in the
UI. On a self-hosted instance, this is harmless (the server's filesystem is the
developer's own machine). On the cloud-hosted deployment, though, this meant either of
two bad outcomes: showing a hosted visitor the raw Linux container filesystem (`/`,
`/bin`, `/etc`, `/usr` — confusing, and reads as broken or unsafe even though the
container held nothing sensitive), or, on a genuinely multi-tenant deployment, letting
strangers browse whatever else happened to be on that shared container.

The actual fix wasn't a nicer picker UI. It was recognizing that "Local Development
analyzing a cloud-hosted backend's disk" was never a coherent idea to begin with,
independent of how the picker was implemented — see
[02-project-vision.md](02-project-vision.md) for the fuller account of this correction.

## The resolution: the server spawns a real native OS dialog

Given the first constraint (browsers can't return real paths) and the fact that Local
Development mode only ever makes sense when the browser and the server share one
machine (the self-hosted case), the correct fix follows directly:

> "Given that, the correct way to get a real native 'Open Folder' dialog, with a real
> absolute path back, is to have the server itself pop a native dialog on its own
> desktop, exactly like an Electron app (VS Code) calls its OS's native picker directly
> rather than rendering one in the DOM."

`web/lib/nativeFolderPicker.ts` implements exactly this, per platform:

- **Windows**: spawns `powershell.exe -NoProfile -STA -Command <script>`, where the
  script uses `System.Windows.Forms.FolderBrowserDialog` (the `-STA` flag is required
  because WinForms dialogs need a Single-Threaded Apartment COM model). The dialog's
  `Description` is set to "Select your project folder"; `ShowNewFolderButton` is
  disabled.
- **macOS**: spawns `osascript -e 'POSIX path of (choose folder with prompt "Select your project folder")'`.
- **Linux**: spawns `zenity --file-selection --directory --title=...` (preferred if
  present) or `kdialog --getexistingdirectory` as a fallback.

In every case, a non-zero exit code (or empty/`__CANCELLED__` output on Windows) is
treated as the user cancelling — not an error — since that's how every one of these
tools actually reports cancellation. Only a genuine `ENOENT` (the command itself not
found) is treated as a real failure.

```mermaid
sequenceDiagram
    actor Dev
    participant Browser
    participant API as POST /api/filesystem/browse-native
    participant Native as nativeFolderPicker.ts
    participant OS as Real OS dialog<br/>(same machine)

    Dev->>Browser: clicks "Browse for Project"
    Browser->>API: POST (no body)
    API->>Native: checkNativePickerAvailability()
    Native-->>API: { available: true }
    API->>Native: openNativeFolderPicker()
    Native->>OS: spawn platform-specific dialog process
    OS-->>Dev: real native "Select Folder" window appears
    Dev->>OS: navigates, clicks OK (or Cancel)
    OS-->>Native: real absolute path (or cancellation)
    Native-->>API: { cancelled } or { cancelled: false, path }
    API->>API: validateProjectFolder(path)
    API-->>Browser: ProjectValidationResult
    Browser->>Browser: renders RepositoryCard or a friendly error
```

The browser never sees a path until the dialog has already closed — there is no
in-app directory-navigation UI anywhere in the product.

## Validation: only two things actually block selection

`web/lib/localFilesystem.ts`'s `validateProjectFolder` gates on exactly two conditions,
stated in its own header comment:

> "Only two things actually block selection: the folder not existing, and no
> package.json (nothing for RenderRight's npm/frontend pipeline to run). Not being a
> git repository is deliberately NOT a hard failure — `RepositorySummary.isGitRepository`
> surfaces it instead, as an advisory ('PR creation will be unavailable') rather than a
> rejection, since detection/verification still work perfectly well without git."

| Condition | Outcome |
|---|---|
| Folder doesn't exist | Hard failure (`reason: 'not-found'`) |
| No `package.json` | Hard failure (`reason: 'not-frontend'`) |
| No `.git` | **Not a failure** — `isGitRepository: false`, `currentBranch: null`, PR creation advisory only |

This is a real, load-bearing distinction the test suite locks in explicitly
(`localFilesystem.test.ts`: a real `git init`'d folder with no `package.json` still
fails as `'not-frontend'`, while a folder with `package.json` and no `.git` at all
succeeds with `isGitRepository: false`).

## Gating Local Development mode itself, honestly

`checkNativePickerAvailability()` is the cheap, non-invasive check (never opens a real
dialog) that decides whether this deployment's server process can spawn a native dialog
at all:

- Windows and macOS: always `{ available: true }` — `powershell.exe`/`osascript` are
  assumed present on every real install of either OS.
- Linux: `{ available: true }` only if a graphical desktop session exists
  (`DISPLAY`/`WAYLAND_DISPLAY` set) **and** `zenity` or `kdialog` is installed.
- Every other platform: `{ available: false, reason: 'Unsupported platform: ...' }`.

On a headless cloud container (Railway, Fly.io — see [30-deployment.md](30-deployment.md)),
`DISPLAY` and `WAYLAND_DISPLAY` are both unset by construction, so this reports
`available: false` truthfully, with no dialog ever attempted:

> "A headless cloud container (Railway, Fly.io) has no desktop at all — trying to spawn
> one there fails immediately and honestly, which is exactly why Local Development mode
> is meant to be unavailable on those deployments — see `checkNativePickerAvailability`,
> used to gate the mode itself, not just this one action."

## The product framing: RenderRight Desktop vs. RenderRight Cloud

Whether Local Development mode is *available* on a given deployment is a real,
detected fact. How the product **presents** that fact went through a real, documented
correction of its own. The original approach disabled and grayed out the Local
Development mode card on a hosted deployment — technically honest, but it read as a
broken or incomplete product, and it was inconsistent with how the GitHub Repository
mode card already handles the analogous "not configured here" case: never disabled,
selectable at all times, with an honest message appearing *inside* the flow once
selected (see [23-ui-architecture.md](23-ui-architecture.md) and
[27-oauth.md](27-oauth.md)).

The corrected, current design treats both modes as **equally first-class execution
environments**, matching how tools like Docker Desktop vs. Docker Hub, or VS Code
Desktop vs. GitHub Codespaces, present a local and a hosted surface as two legitimate
ways to run the same product, not a working feature and a degraded one:

- Neither `ModeCard` (Local Development, GitHub Repository) is ever grayed out,
  disabled, or shown with warning-colored text — see `web/components/ModeCard.tsx`,
  which as of this writing has no `disabled` prop at all.
- A cloud deployment identifies itself with a small, neutral "Cloud" badge next to the
  wordmark (reusing `native-picker-status`'s existing `available` signal — no new
  detection logic was added purely for this label).
- Selecting Local Development on a cloud deployment proceeds normally into the flow.
  Instead of a "Browse for Project" button that could only ever fail, it shows a
  calm, informational panel: *"RenderRight Desktop — Local Development analyzes your
  own machine... It runs on RenderRight Desktop, separately from this hosted
  RenderRight Cloud deployment,"* followed by the exact `git clone` /
  `npm install` / `npm run dev --workspace=web` commands to run it locally, and a
  closing line confirming Local Development works immediately once running there — no
  further setup needed.
- The wording deliberately avoids "unavailable," "cannot," or "unsupported" — the
  product's own words frame this as a legitimate second execution environment to switch
  to, not a missing feature.

## Why this is the correct architecture, not a workaround

Three alternatives were considered and rejected during this project's own history (see
[13-engineering-philosophy.md](13-engineering-philosophy.md)'s Value 7 for the fuller
account):

- **A local companion/agent process** the hosted page talks to over `localhost` (the
  pattern tools like Ollama or Docker Desktop use): rejected as disproportionate —
  it requires solving a real cross-origin pairing/auth problem (how does an arbitrary
  hosted browser tab prove which local agent belongs to it) and a mixed-content
  problem (an `https://` page fetching `http://localhost`), for a benefit — avoiding
  `npm run dev` — nobody had actually asked for.
- **An upload architecture** (Google Drive-style: the browser uploads the project's
  files to the server): rejected explicitly, because it would mean running arbitrary,
  uploaded, untrusted code on shared cloud infrastructure — a real security posture
  change this project deliberately does not want to make, and it would also quietly
  break the "analyze your real, live working copy" promise Local Development makes
  (an uploaded snapshot is not a live `localhost` dev server).
- **An Electron desktop app**: a coherent long-term direction (see
  [35-future-roadmap.md](35-future-roadmap.md)) but a much larger investment
  (packaging, code-signing, auto-update) than the actual problem — the product framing
  fix — required.

The chosen architecture costs nothing extra: no new service, no new attack surface, no
new failure mode beyond what already existed. It simply stops pretending one deployment
shape can serve both workflows, and says so, clearly, in the product's own language.

## See also

[02-project-vision.md](02-project-vision.md), [05-complete-architecture.md](05-complete-architecture.md),
[13-engineering-philosophy.md](13-engineering-philosophy.md), [23-ui-architecture.md](23-ui-architecture.md),
[24-api.md](24-api.md), [30-deployment.md](30-deployment.md), [32-security.md](32-security.md),
[34-limitations.md](34-limitations.md)
