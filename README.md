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


## API key configuration

The installed desktop app uses one of two safe local options:
1. Paste keys into **Settings → AI providers**. Syntaxa encrypts the saved keys with Electron `safeStorage` on that Windows PC.
2. For local developer runs, set the Windows process environment variables `GROQ_API_KEY` and/or `GEMINI_API_KEY` before launching Syntaxa. Environment variables take precedence over locally saved keys.

**GitHub Actions repository secrets are only exposed to GitHub Actions workflow runs.** They do not travel with a downloaded installer and must never be embedded in the public EXE. The repository secrets are useful for CI workflows or a separately deployed private backend; the desktop build intentionally does not copy them into the installer.


## Automatic AI model updates

Open **Settings → AI Updates** to inspect the model catalog and change history.

- Syntaxa checks for catalog changes at startup when the last successful check is at least 24 hours old, then checks at hourly intervals while the desktop app is running.
- Use **Check for updates** to refresh the catalog manually.
- Catalog snapshots and change history are stored locally in the app's Windows user-data folder.
- Catalog refreshes use model-list endpoints only; they do not send inference prompts or switch the model selected for chat.
- Model prices are shown per 1 million tokens when the source provides price data. Missing pricing is shown as **Unknown**, never as free.
- When a provider request fails, its previously saved models are retained.

### Provider catalog sources

OpenRouter's public catalog is queried without a key. Groq, Gemini, DeepSeek, Mistral, Cohere, Cloudflare Workers AI, and NVIDIA NIM can be queried when their corresponding API keys (and the Cloudflare Account ID) are configured in **Settings → AI providers**. SambaNova is shown as a provider but is not queried directly because its API does not expose a documented model-list endpoint; compatible models may still appear in the OpenRouter catalog.

OpenRouter is also available as a chat and Agent provider. Select a model in **AI Updates** to make it the active OpenRouter model. Some free models may not support tool calling, so Agent tasks depend on the selected model's capabilities.

API keys entered in Settings are encrypted using Electron `safeStorage` and are only decrypted in the Electron main process. Optional environment variables are `OPENROUTER_API_KEY`, `DEEPSEEK_API_KEY`, `MISTRAL_API_KEY`, `COHERE_API_KEY`, `CLOUDFLARE_API_TOKEN`, and `NVIDIA_API_KEY`; Cloudflare also requires `cloudflareAccountId` in local settings.

Model discovery references:
- OpenRouter: https://openrouter.ai/docs/api/api-reference/models/get-models
- Groq: https://console.groq.com/docs/models
- Gemini: https://ai.google.dev/api/models
- DeepSeek: https://api-docs.deepseek.com/api/list-models/
- Mistral: https://docs.mistral.ai/api/endpoint/models
- Cohere: https://docs.cohere.com/v2/reference/list-models
- Cloudflare Workers AI: https://developers.cloudflare.com/api/resources/ai/subresources/models/methods/list/
