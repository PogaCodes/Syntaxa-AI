# Syntaxa AI

Syntaxa is a Windows desktop coding assistant powered by your own Groq and Google Gemini API keys.

## Included features
- AI chat with Groq and Gemini provider selection
- Readable Markdown responses with formatted headings, lists, links and copyable code blocks
- Local conversation archive with restore and clear-history controls
- Project folder picker and local project file explorer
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

## Download from GitHub Actions
Every push to `main` runs the **Build Windows installer** workflow. Open the repository's Actions tab, select the latest successful run, and download the `Syntaxa-AI-Windows-Installer` artifact.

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
