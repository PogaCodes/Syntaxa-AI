# Syntaxa AI

Syntaxa is a Windows desktop coding assistant powered by your own Groq and Google Gemini API keys.

## Included features
- AI chat with Groq and Gemini provider selection
- Project folder picker and local project file explorer
- Monaco code editor with save-to-disk support
- Agent mode that prepares new/replacement files for your review before applying
- CMD and PowerShell command runner with a confirmation before every command
- Permission-confirmed screen capture analysis through Gemini
- Local profile, local conversation history and preferences
- API keys encrypted with Electron's OS-backed safeStorage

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
