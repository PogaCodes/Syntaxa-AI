# Syntaxa AI

Syntaxa is a Windows desktop coding assistant powered by your own Groq and Google Gemini API keys.

## Included features
- AI chat with Groq and Gemini provider selection
- Readable Markdown responses with formatted headings, lists, links and copyable code blocks
- Local conversation archive with restore and clear-history controls
- Project manager with recent workspaces, create, switch, rename, remove-from-list and Recycle Bin actions
- Chat attachments for code/text files, images and PDFs (Gemini supports images and PDFs; Groq supports text/code files)
- Monaco code editor with save-to-disk support and live agent updates
- Project-aware agent mode for reading and updating files in the active workspace
- CMD and PowerShell command runner with a confirmation before every command
- Permission-confirmed screen capture analysis through Gemini
- Local profile, preferences and encrypted API keys using Electron's OS-backed safeStorage
- Workspace file access rejects traversal paths and symbolic links

## Run from source
Requirements: Windows and Node.js 22 or newer.

Open one terminal:
```powershell
npm install
npm run dev
```

Open a second terminal:
```powershell
npm start
```

## Build the Windows installer locally
```powershell
npm run dist
```
The installer is written to `release/`.

## Automatic updates

The installed Windows app checks GitHub Releases on startup and every six hours. When a new version is available, choose **Update** in the top bar, wait for the download to finish, then choose **Restart to update**.

To publish a new app version:
1. Increase the `version` in `package.json`.
2. Commit and push the changes to `main`.
3. Create and push a matching version tag, such as `v0.4.1` for package version `0.4.1`.

The **Release Windows installer** workflow builds the NSIS installer and publishes the installer plus `latest.yml` to a public GitHub Release. You can either push a matching `vX.Y.Z` tag or open [Actions → Release Windows installer](https://github.com/PogaCodes/Syntaxa-AI/actions/workflows/release-windows.yml) and choose **Run workflow** on `main` to publish the current package version.

**One-time migration:** builds older than 0.3.1 do not contain the updater. Install the first updater-enabled 0.3.1 installer manually once; later tagged releases can arrive through the in-app updater.

## Download from GitHub Actions
Every push to `main` runs the **Build Windows installer** workflow and creates a test artifact. Open the repository's Actions tab, select the latest successful run, and download the `Syntaxa-AI-Windows-Installer` artifact.

## Configure AI
Open Settings → AI providers and paste your own Groq and/or Gemini API keys. Keys are encrypted with Electron secure storage and are not placed in frontend source code.

## Safety and scope
- Terminal commands require explicit confirmation.
- Agent-generated file changes are reviewed and confirmed before writing.
- File reads/writes are restricted to the currently opened project folder.
- Screen capture requires confirmation before the screenshot is sent to Gemini.
- This is an early functional foundation; it does not provide unlimited model usage. Provider rate limits and billing still apply.


## API key configuration

The installed desktop app uses one of two safe local options:
1. Paste keys into **Settings → AI providers**. Syntaxa encrypts the saved keys with Electron `safeStorage` on that Windows PC.
2. For local developer runs, set the Windows process environment variables `GROQ_API_KEY` and/or `GEMINI_API_KEY` before launching Syntaxa. Environment variables take precedence over locally saved keys.

**GitHub Actions repository secrets are only exposed to GitHub Actions workflow runs.** They do not travel with a downloaded installer and must never be embedded in the public EXE. The repository secrets are useful for CI workflows or a separately deployed private backend; the desktop build intentionally does not copy them into the installer.
