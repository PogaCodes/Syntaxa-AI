const { app, BrowserWindow, ipcMain, dialog, desktopCapturer, safeStorage } = require("electron");
const path = require("node:path");
const fs = require("node:fs/promises");
const { spawn } = require("node:child_process");
const crypto = require("node:crypto");
const { PROVIDERS, ENV_KEYS, fetchProvider, compareCatalog } = require("./model-catalog.cjs");
const activeAgents = new Map();

const isDev = !app.isPackaged;
let mainWindow;
const ignored = new Set(["node_modules", ".git", "dist", "release", ".next", ".cache"]);

function settingsPath() { return path.join(app.getPath("userData"), "settings.json"); }
async function readSettingsFile() {
  try { return JSON.parse(await fs.readFile(settingsPath(), "utf8")); }
  catch {
    return { provider: "groq", groqModel: "openai/gpt-oss-120b", geminiModel: "gemini-3.8-flash", openrouterModel: "", autoModelUpdates: true, theme: "dark", animations: true, fontSize: 14 };
  }
}
async function writeSettingsFile(value) {
  await fs.mkdir(app.getPath("userData"), { recursive: true });
  await fs.writeFile(settingsPath(), JSON.stringify(value, null, 2), "utf8");
}
function decryptKey(value) {
  if (!value) return "";
  try { return safeStorage.decryptString(Buffer.from(value, "base64")); }
  catch { return ""; }
}
function encryptKey(value) {
  if (!safeStorage.isEncryptionAvailable()) throw new Error("Windows secure credential storage is unavailable.");
  return safeStorage.encryptString(value).toString("base64");
}
function assertInside(root, requested) {
  const resolvedRoot = path.resolve(root);
  const resolved = path.resolve(resolvedRoot, requested);
  if (resolved !== resolvedRoot && !resolved.startsWith(resolvedRoot + path.sep)) {
    throw new Error("That path is outside the opened project.");
  }
  return resolved;
}
function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440, height: 900, minWidth: 1050, minHeight: 680,
    backgroundColor: "#09090b", title: "Syntaxa AI",
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true, nodeIntegration: false, sandbox: true
    }
  });
  if (isDev) mainWindow.loadURL("http://127.0.0.1:5173");
  else mainWindow.loadFile(path.join(__dirname, "..", "dist", "index.html"));
}
app.whenReady().then(() => {
  createWindow();
  void refreshModelCatalogIfDue();
  setInterval(() => { void refreshModelCatalogIfDue(); }, 60 * 60 * 1000);
  app.on("activate", () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
app.on("window-all-closed", () => { if (process.platform !== "darwin") app.quit(); });

ipcMain.handle("app:version", () => app.getVersion());
ipcMain.handle("settings:get", async () => {
  const value = await readSettingsFile();
  const configured = {};
  const keySources = {};
  for (const provider of PROVIDERS) {
    const envName = ENV_KEYS[provider.id];
    const fromEnvironment = Boolean(envName && process.env[envName]);
    const fromDevice = Boolean(value[provider.id + "Key"]);
    configured[provider.id] = provider.id === "openrouter" ? true : (fromEnvironment || fromDevice);
    keySources[provider.id] = fromEnvironment ? "environment" : (fromDevice ? "device" : "missing");
  }
  return {
    provider: value.provider || "groq",
    groqModel: value.groqModel || "openai/gpt-oss-120b",
    geminiModel: value.geminiModel || "gemini-3.8-flash",
    openrouterModel: value.openrouterModel || "",
    theme: value.theme || "dark",
    animations: value.animations !== false,
    fontSize: value.fontSize || 14,
    autoModelUpdates: value.autoModelUpdates !== false,
    providerConfigured: configured,
    providerKeySources: keySources,
    groqConfigured: configured.groq,
    geminiConfigured: configured.gemini,
    openrouterConfigured: Boolean(process.env.OPENROUTER_API_KEY || value.openrouterKey),
    groqKeySource: keySources.groq,
    geminiKeySource: keySources.gemini,
    openrouterKeySource: keySources.openrouter,
    cloudflareAccountId: value.cloudflareAccountId || ""
  };
});
ipcMain.handle("settings:save", async (_event, updates) => {
  const value = await readSettingsFile();
  ["provider", "groqModel", "geminiModel", "openrouterModel", "theme", "animations", "fontSize", "autoModelUpdates", "cloudflareAccountId"].forEach(key => {
    if (updates && Object.prototype.hasOwnProperty.call(updates, key)) value[key] = updates[key];
  });
  await writeSettingsFile(value);
  if (updates && updates.autoModelUpdates === true) void refreshModelCatalogIfDue();
  return true;
});
ipcMain.handle("settings:key", async (_event, provider, key) => {
  if (!Object.prototype.hasOwnProperty.call(ENV_KEYS, provider)) throw new Error("Unknown AI provider.");
  const value = await readSettingsFile();
  if (key && key.trim()) value[provider + "Key"] = encryptKey(key.trim());
  else delete value[provider + "Key"];
  await writeSettingsFile(value);
  return true;
});

const modelCatalogPath = () => path.join(app.getPath("userData"), "model-catalog.json");
let modelCatalogSyncPromise = null;

async function readModelCatalog() {
  try {
    const value = JSON.parse(await fs.readFile(modelCatalogPath(), "utf8"));
    return {
      models: Array.isArray(value.models) ? value.models : [],
      providers: Array.isArray(value.providers) ? value.providers : [],
      updates: Array.isArray(value.updates) ? value.updates : [],
      lastCheckedAt: value.lastCheckedAt || null
    };
  } catch {
    return { models: [], providers: [], updates: [], lastCheckedAt: null };
  }
}

function providerKey(providerId, settings) {
  const envName = ENV_KEYS[providerId];
  return (envName && process.env[envName]) || decryptKey(settings[providerId + "Key"]);
}

async function syncModelCatalog() {
  if (modelCatalogSyncPromise) return modelCatalogSyncPromise;
  modelCatalogSyncPromise = (async () => {
    const settings = await readSettingsFile();
    const previous = await readModelCatalog();
    const timestamp = new Date().toISOString();
    const syncedModels = [];
    const successfulProviders = new Set();
    const providerStates = [];

    for (const provider of PROVIDERS) {
      if (provider.supported === false) {
        providerStates.push({ id: provider.id, name: provider.name, status: "unsupported", description: provider.description, modelCount: 0, lastSyncedAt: null });
        continue;
      }
      const key = providerKey(provider.id, settings);
      if (provider.auth && !key) {
        providerStates.push({ id: provider.id, name: provider.name, status: "not_configured", description: provider.description, modelCount: previous.models.filter(model => model.providerId === provider.id).length, lastSyncedAt: null });
        continue;
      }
      try {
        const models = await fetchProvider(provider, key, settings);
        syncedModels.push(...models);
        successfulProviders.add(provider.id);
        providerStates.push({ id: provider.id, name: provider.name, status: "connected", description: provider.description, modelCount: models.length, lastSyncedAt: timestamp });
      } catch (error) {
        const preserved = previous.models.filter(model => model.providerId === provider.id);
        syncedModels.push(...preserved);
        providerStates.push({ id: provider.id, name: provider.name, status: "error", description: provider.description, modelCount: preserved.length, lastSyncedAt: null, error: String(error.message || "Sync failed").slice(0, 240) });
      }
    }

    const retained = previous.models.filter(model => !successfulProviders.has(model.providerId));
    const currentModels = retained.concat(syncedModels).sort((a, b) => a.providerName.localeCompare(b.providerName) || a.name.localeCompare(b.name));
    const events = compareCatalog(previous.models, currentModels, successfulProviders, timestamp);
    const store = {
      models: currentModels,
      providers: providerStates,
      updates: events.concat(previous.updates || []).slice(0, 200),
      lastCheckedAt: timestamp
    };
    await fs.mkdir(app.getPath("userData"), { recursive: true });
    await fs.writeFile(modelCatalogPath(), JSON.stringify(store, null, 2), "utf8");
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send("models:updated", store);
    return store;
  })();
  try {
    return await modelCatalogSyncPromise;
  } finally {
    modelCatalogSyncPromise = null;
  }
}

async function refreshModelCatalogIfDue() {
  try {
    const settings = await readSettingsFile();
    if (settings.autoModelUpdates === false) return;
    const catalog = await readModelCatalog();
    const last = catalog.lastCheckedAt ? Date.parse(catalog.lastCheckedAt) : 0;
    if (!last || Date.now() - last >= 24 * 60 * 60 * 1000) await syncModelCatalog();
  } catch (error) {
    console.error("[Syntaxa] Model catalog update failed:", error.message);
  }
}

ipcMain.handle("models:get", async () => {
  const catalog = await readModelCatalog();
  const settings = await readSettingsFile();
  return { ...catalog, autoUpdateEnabled: settings.autoModelUpdates !== false, nextCheckAt: catalog.lastCheckedAt && settings.autoModelUpdates !== false ? new Date(Date.parse(catalog.lastCheckedAt) + 24 * 60 * 60 * 1000).toISOString() : null };
});
ipcMain.handle("models:sync", async () => syncModelCatalog());

async function requestGroq(config, payload) {
  // Environment variables override the encrypted per-device key.
  // GitHub Actions secrets are not automatically available to installed desktop apps.
  const key = process.env.GROQ_API_KEY || decryptKey(config.groqKey);
  if (!key) throw new Error("Groq API key is missing. Add it in Settings → AI providers.");
  const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + key },
    body: JSON.stringify({
      model: payload.model || config.groqModel || "openai/gpt-oss-120b",
      messages: payload.messages,
      temperature: 0.3
    })
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error((data.error && data.error.message) || ("Groq request failed (" + response.status + ")."));
  return (data.choices && data.choices[0] && data.choices[0].message.content) || "The model returned an empty response.";
}
async function requestOpenRouter(config, payload) {
  const key = process.env.OPENROUTER_API_KEY || decryptKey(config.openrouterKey);
  if (!key) throw new Error("OpenRouter API key is missing. Add it in Settings → AI providers.");
  const model = payload.model || config.openrouterModel;
  if (!model) throw new Error("Choose an OpenRouter model in AI Updates before starting a chat.");
  const response = await fetch("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + key,
      "X-Title": "Syntaxa AI"
    },
    body: JSON.stringify({ model, messages: payload.messages, temperature: 0.3 })
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error((data.error && data.error.message) || ("OpenRouter request failed (" + response.status + ")."));
  return (data.choices && data.choices[0] && data.choices[0].message.content) || "The model returned an empty response.";
}
async function requestGemini(config, payload) {
  // Environment variables override the encrypted per-device key.
  const key = process.env.GEMINI_API_KEY || decryptKey(config.geminiKey);
  if (!key) throw new Error("Gemini API key is missing. Add it in Settings → AI providers.");
  const messages = (payload.messages || []).filter(message => message.role !== "system").map(message => ({
    role: message.role === "assistant" ? "model" : "user",
    parts: [{ text: String(message.content || "") }]
  }));
  const system = (payload.messages || []).find(message => message.role === "system");
  const last = messages.length ? messages.pop() : { role: "user", parts: [{ text: "" }] };
  if (system) last.parts.unshift({ text: "System instructions:\n" + system.content + "\n\n" });
  if (payload.imageBase64) last.parts.push({ inlineData: { mimeType: "image/png", data: payload.imageBase64 } });
  messages.push(last);
  const model = payload.model || config.geminiModel || "gemini-3.8-flash";
  const response = await fetch("https://generativelanguage.googleapis.com/v1beta/models/" + encodeURIComponent(model) + ":generateContent?key=" + encodeURIComponent(key), {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ contents: messages, generationConfig: { temperature: 0.3 } })
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error((data.error && data.error.message) || ("Gemini request failed (" + response.status + ")."));
  return (data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts || []).map(part => part.text || "").join("") || "The model returned an empty response.";
}
ipcMain.handle("ai:chat", async (_event, payload) => {
  if (!payload || !Array.isArray(payload.messages)) throw new Error("Invalid chat request.");
  const config = await readSettingsFile();
  const provider = payload.provider || config.provider || "groq";
  if (provider === "gemini") return requestGemini(config, payload);
  if (provider === "openrouter") return requestOpenRouter(config, payload);
  if (provider === "groq") return requestGroq(config, payload);
  throw new Error("Unsupported chat provider.");
});



const GROQ_AGENT_TOOLS = [
  { type: "function", function: { name: "list_project_files", description: "List files and folders in the currently opened project. Use this before editing unfamiliar projects.", parameters: { type: "object", properties: {}, required: [] } } },
  { type: "function", function: { name: "read_project_file", description: "Read a text file from the opened project. The path must be relative to the project root.", parameters: { type: "object", properties: { path: { type: "string", description: "Relative file path" } }, required: ["path"] } } },
  { type: "function", function: { name: "write_project_file", description: "Create or directly update a text file in the opened project. Changes are saved immediately and appear in the user's editor. Existing files are backed up first. Never use this for files outside the project.", parameters: { type: "object", properties: { path: { type: "string", description: "Relative file path" }, content: { type: "string", description: "Complete file contents to save" } }, required: ["path", "content"] } } },
  { type: "function", function: { name: "run_project_command", description: "Run a command in the opened project. The app will ask the user to approve it before execution.", parameters: { type: "object", properties: { command: { type: "string", description: "Command to execute" }, shell: { type: "string", enum: ["cmd", "powershell"], description: "Windows command shell" } }, required: ["command", "shell"] } } }
];

const GEMINI_AGENT_TOOLS = [{
  functionDeclarations: [
    { name: "list_project_files", description: "List files and folders in the opened project.", parameters: { type: "OBJECT", properties: {} } },
    { name: "read_project_file", description: "Read a text file from the opened project using a relative path.", parameters: { type: "OBJECT", properties: { path: { type: "STRING", description: "Relative file path" } }, required: ["path"] } },
    { name: "write_project_file", description: "Create or directly update a project file. The change is saved immediately and appears in the editor. Existing files are backed up before replacement.", parameters: { type: "OBJECT", properties: { path: { type: "STRING", description: "Relative file path" }, content: { type: "STRING", description: "Complete file contents" } }, required: ["path", "content"] } },
    { name: "run_project_command", description: "Run a command in the opened project. The app asks the user to approve it first.", parameters: { type: "OBJECT", properties: { command: { type: "STRING", description: "Command to execute" }, shell: { type: "STRING", enum: ["cmd", "powershell"] } }, required: ["command", "shell"] } }
  ]
}];

function emitAgent(event, data) {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send("agent:event", { event, ...data, timestamp: Date.now() });
}
function ensureAgentRunning(controller) {
  if (controller.signal.aborted) throw new Error("Agent stopped by user.");
}
function isSensitiveAgentPath(relativePath) {
  const normalized=String(relativePath||"").replaceAll("\\\\","/").toLowerCase();
  const segments=normalized.split("/");
  const base=segments[segments.length-1]||"";
  return segments.some(part=>part===".env"||part.startsWith(".env.")||part===".ssh"||part===".aws"||part==="secrets") ||
    [".netrc",".npmrc",".pypirc",".git-credentials","id_rsa","id_ed25519","credentials.json","secrets.json"].includes(base) ||
    /\\.(pem|key|p12|pfx|keystore)$/i.test(base);
}

async function resolveAgentFile(root, relativePath) {
  if (typeof relativePath !== "string" || !relativePath.trim()) throw new Error("A relative file path is required.");
  if (isSensitiveAgentPath(relativePath)) throw new Error("Syntaxa cannot access credential or secret files.");
  const normalized = relativePath.replaceAll("\\", "/");
  const parts = normalized.split("/");
  if (path.isAbsolute(relativePath) || /^[a-z]:/i.test(relativePath) || parts.some(part => !part || part === "." || part === "..") || normalized.includes("\0")) {
    throw new Error("Only normal relative paths inside the opened project are allowed.");
  }
  const full = assertInside(root, normalized);
  let cursor = path.resolve(root);
  for (const part of parts) {
    cursor = path.join(cursor, part);
    try {
      const info = await fs.lstat(cursor);
      if (info.isSymbolicLink()) throw new Error("Symbolic links are not allowed in agent file operations.");
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
  }
  return full;
}
async function listAgentFiles(root) {
  if (!root) throw new Error("Open a project folder first.");
  const output = [];
  async function walk(directory, relative, depth) {
    if (depth > 5 || output.length >= 500) return;
    const entries = await fs.readdir(directory, { withFileTypes: true });
    entries.sort((a, b) => Number(b.isDirectory()) - Number(a.isDirectory()) || a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (ignored.has(entry.name) || entry.name === ".git" || entry.name === ".syntaxa-backups" || isSensitiveAgentPath(path.join(relative, entry.name))) continue;
      if (entry.isSymbolicLink()) continue;
      const rel = path.join(relative, entry.name).replaceAll("\\", "/");
      output.push({ path: rel, type: entry.isDirectory() ? "directory" : "file" });
      if (entry.isDirectory()) await walk(path.join(directory, entry.name), rel, depth + 1);
      if (output.length >= 500) return;
    }
  }
  await walk(root, "", 0);
  return output;
}
async function readAgentFile(root, relativePath) {
  const full = await resolveAgentFile(root, relativePath);
  const stat = await fs.stat(full);
  if (!stat.isFile() || stat.size > 1_500_000) throw new Error("Only text files smaller than 1.5 MB can be read by the agent.");
  return fs.readFile(full, "utf8");
}
async function writeAgentFile(root, relativePath, newContent) {
  const full = await resolveAgentFile(root, relativePath);
  if (typeof newContent !== "string" || newContent.length > 1_500_000) throw new Error("File contents are empty or too large (maximum 1.5 MB).");
  const rootId = crypto.createHash("sha256").update(path.resolve(root).toLowerCase()).digest("hex").slice(0, 16);
  let backup = null;
  try {
    const stat = await fs.stat(full);
    if (!stat.isFile()) throw new Error("The agent can only create or replace files, not folders.");
    const old = await fs.readFile(full);
    const backupRoot = path.join(app.getPath("userData"), "agent-backups", rootId);
    await fs.mkdir(backupRoot, { recursive: true });
    const relativeSafe = relativePath.replaceAll("\\", "/").split("/").join("__");
    backup = path.join(backupRoot, relativeSafe + "." + Date.now() + ".bak");
    await fs.writeFile(backup, old);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  await fs.mkdir(path.dirname(full), { recursive: true });
  await fs.writeFile(full, newContent, "utf8");
  emitAgent("file_changed", { path: relativePath.replaceAll("\\", "/"), backup });
  return { path: relativePath.replaceAll("\\", "/"), created: !backup, backup };
}
async function executeAgentCommand(root, command, shell) {
  if (typeof command !== "string" || !command.trim()) throw new Error("The command is empty.");
  const confirmation = await dialog.showMessageBox(mainWindow, {
    type: "warning",
    title: "Syntaxa command approval",
    message: "Allow Syntaxa to run this command?",
    detail: command + "\n\nWorking directory:\n" + root + "\n\nCommands can modify files or install software.",
    buttons: ["Run command", "Cancel"],
    defaultId: 1,
    cancelId: 1,
    noLink: true
  });
  if (confirmation.response !== 0) return { cancelled: true, output: "User declined the command." };
  emitAgent("command_started", { command, shell });
  const isPowerShell = shell === "powershell";
  const executable = isPowerShell ? "powershell.exe" : "cmd.exe";
  const args = isPowerShell
    ? ["-NoLogo", "-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", command]
    : ["/d", "/s", "/c", command];
  return new Promise((resolve, reject) => {
    const child = spawn(executable, args, { cwd: root, windowsHide: true, shell: false });
    let output = "";
    const append = chunk => { output += chunk.toString(); if (output.length > 40000) output = output.slice(-40000); };
    child.stdout.on("data", append);
    child.stderr.on("data", append);
    const timer = setTimeout(() => { child.kill(); append("\n[Syntaxa] Command timed out after 120 seconds."); }, 120000);
    child.on("error", reject);
    child.on("close", code => {
      clearTimeout(timer);
      emitAgent("command_finished", { command, exitCode: code });
      resolve({ output, exitCode: code });
    });
  });
}
async function executeAgentTool(root, toolName, args) {
  if (toolName === "list_project_files") return { files: await listAgentFiles(root) };
  if (toolName === "read_project_file") return { path: args.path, content: await readAgentFile(root, args.path) };
  if (toolName === "write_project_file") return { ...await writeAgentFile(root, args.path, args.content) };
  if (toolName === "run_project_command") return await executeAgentCommand(root, args.command, args.shell || "cmd");
  throw new Error("Unknown agent tool: " + toolName);
}
async function runOpenAICompatibleAgent(config, payload, controller, providerId) {
  const envName = ENV_KEYS[providerId];
  const key = (envName && process.env[envName]) || decryptKey(config[providerId + "Key"]);
  if (!key) throw new Error((providerId === "openrouter" ? "OpenRouter" : "Groq") + " API key is missing. Add it in Settings → AI providers.");
  const isOpenRouter = providerId === "openrouter";
  const model = payload.model || (isOpenRouter ? config.openrouterModel : config.groqModel);
  if (!model) throw new Error("Choose an OpenRouter model in AI Updates before starting an agent task.");
  const endpoint = isOpenRouter ? "https://openrouter.ai/api/v1/chat/completions" : "https://api.groq.com/openai/v1/chat/completions";
  const messages = [{ role: "system", content: payload.systemPrompt }, ...(payload.messages || []).map(message => ({ role: message.role, content: message.content }))];
  for (let round = 0; round < 12; round++) {
    ensureAgentRunning(controller);
    emitAgent("thinking", { label: round === 0 ? "Planning the task" : "Reviewing tool results", round: round + 1 });
    const headers = { "Content-Type": "application/json", Authorization: "Bearer " + key };
    if (isOpenRouter) headers["X-Title"] = "Syntaxa AI";
    const response = await fetch(endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify({ model, messages, tools: GROQ_AGENT_TOOLS, tool_choice: "auto", parallel_tool_calls: false, temperature: 0.2 }),
      signal: controller.signal
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error((data.error && data.error.message) || ((isOpenRouter ? "OpenRouter" : "Groq") + " agent request failed (" + response.status + ")."));
    const message = data.choices && data.choices[0] && data.choices[0].message;
    if (!message) throw new Error((isOpenRouter ? "OpenRouter" : "Groq") + " returned an empty agent response.");
    const calls = message.tool_calls || [];
    if (!calls.length) return message.content || "Task finished, but the model returned no text.";
    messages.push(message);
    for (const call of calls) {
      ensureAgentRunning(controller);
      const name = call.function && call.function.name;
      let args;
      try { args = JSON.parse((call.function && call.function.arguments) || "{}"); }
      catch { args = {}; }
      emitAgent("tool_started", { tool: name, label: agentToolLabel(name, args) });
      try {
        const result = await executeAgentTool(payload.project, name, args);
        messages.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify(result) });
        emitAgent("tool_finished", { tool: name, label: agentToolLabel(name, args), result: result.path || (result.cancelled ? "Cancelled" : "Completed") });
      } catch (error) {
        messages.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify({ error: error.message }) });
        emitAgent("tool_error", { tool: name, label: agentToolLabel(name, args), message: error.message });
      }
    }
  }
  throw new Error("Syntaxa reached the 12-step tool limit. Ask it to continue with the remaining work.");
}
async function runGroqAgent(config, payload, controller) {
  return runOpenAICompatibleAgent(config, payload, controller, "groq");
}
async function runOpenRouterAgent(config, payload, controller) {
  return runOpenAICompatibleAgent(config, payload, controller, "openrouter");
}
async function runGeminiAgent(config, payload, controller) {
  const key = process.env.GEMINI_API_KEY || decryptKey(config.geminiKey);
  if (!key) throw new Error("Gemini API key is missing. Add it in Settings → AI providers.");
  const model = payload.model || config.geminiModel || "gemini-3.8-flash";
  const systemInstruction = { parts: [{ text: payload.systemPrompt }] };
  const contents = (payload.messages || []).map(message => ({ role: message.role === "assistant" ? "model" : "user", parts: [{ text: String(message.content || "") }] }));
  for (let round = 0; round < 12; round++) {
    ensureAgentRunning(controller);
    emitAgent("thinking", { label: round === 0 ? "Planning the task" : "Reviewing tool results", round: round + 1 });
    const response = await fetch("https://generativelanguage.googleapis.com/v1beta/models/" + encodeURIComponent(model) + ":generateContent?key=" + encodeURIComponent(key), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        systemInstruction,
        contents,
        tools: GEMINI_AGENT_TOOLS,
        toolConfig: { functionCallingConfig: { mode: "AUTO" } },
        generationConfig: { temperature: 0.2 }
      }),
      signal: controller.signal
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error((data.error && data.error.message) || ("Gemini agent request failed (" + response.status + ")."));
    const candidate = data.candidates && data.candidates[0];
    const parts = candidate && candidate.content && candidate.content.parts || [];
    if (!parts.length) throw new Error("Gemini returned an empty agent response.");
    const calls = parts.filter(part => part.functionCall && part.functionCall.name);
    if (!calls.length) return parts.map(part => part.text || "").filter(Boolean).join("\n") || "Task finished.";
    contents.push(candidate.content);
    const responses = [];
    for (const part of calls) {
      ensureAgentRunning(controller);
      const name = part.functionCall.name;
      const args = part.functionCall.args || {};
      emitAgent("tool_started", { tool: name, label: agentToolLabel(name, args) });
      try {
        const result = await executeAgentTool(payload.project, name, args);
        responses.push({ functionResponse: { name, response: result } });
        emitAgent("tool_finished", { tool: name, label: agentToolLabel(name, args), result: result.path || (result.cancelled ? "Cancelled" : "Completed") });
      } catch (error) {
        responses.push({ functionResponse: { name, response: { error: error.message } } });
        emitAgent("tool_error", { tool: name, label: agentToolLabel(name, args), message: error.message });
      }
    }
    contents.push({ role: "user", parts: responses });
  }
  throw new Error("Syntaxa reached the 12-step tool limit. Ask it to continue with the remaining work.");
}
function agentToolLabel(name, args) {
  if (name === "list_project_files") return "Inspecting the project";
  if (name === "read_project_file") return "Reading " + (args.path || "project file");
  if (name === "write_project_file") return "Saving " + (args.path || "project file");
  if (name === "run_project_command") return "Running " + (args.command || "project command");
  return "Using " + name;
}
ipcMain.handle("agent:run", async (event, payload) => {
  if (!payload || !Array.isArray(payload.messages)) throw new Error("Invalid agent request.");
  const controller = new AbortController();
  activeAgents.set(event.sender.id, controller);
  try {
    const config = await readSettingsFile();
    const provider = payload.provider || config.provider || "groq";
    emitAgent("task_started", { label: "Syntaxa agent started", provider });
    const systemPrompt = "You are Syntaxa, an autonomous coding agent running inside a desktop IDE. Use tools instead of merely telling the user how to edit files. First inspect the project. Read the relevant existing code before changing it. Make focused changes and write them immediately using write_project_file; every write is saved to disk immediately and pushed to the editor. You may create new files. Existing files are backed up before replacement. Never delete files, modify anything outside the opened project, read secrets such as .env files, or claim work you did not perform. Do not list or read node_modules, .git, dist, release or generated build folders. Use run_project_command for tests/builds only when necessary; the app asks the user before executing each command. After changes, explain what changed, list affected paths and mention any tests you ran or could not run. Project root: " + (payload.project || "(no project folder open)") + (payload.selectedFile ? "\nCurrently selected file: " + payload.selectedFile + "\nCurrent editor contents:\n" + String(payload.selectedContent || "").slice(0, 12000) : "");
    const agentPayload = { ...payload, systemPrompt };
    const result = provider === "gemini"
      ? await runGeminiAgent(config, agentPayload, controller)
      : provider === "openrouter"
        ? await runOpenRouterAgent(config, agentPayload, controller)
        : await runGroqAgent(config, agentPayload, controller);
    emitAgent("task_finished", { label: "Task completed" });
    return result;
  } catch (error) {
    const message = error.name === "AbortError" ? "Agent stopped by user." : error.message;
    emitAgent("task_error", { message });
    throw new Error(message);
  } finally {
    activeAgents.delete(event.sender.id);
  }
});
ipcMain.handle("agent:cancel", (event) => {
  const controller = activeAgents.get(event.sender.id);
  if (controller) controller.abort();
  return true;
});

ipcMain.handle("project:open", async () => {
  const result = await dialog.showOpenDialog(mainWindow, { properties: ["openDirectory"] });
  return result.canceled ? null : result.filePaths[0];
});
ipcMain.handle("project:list", async (_event, root) => {
  if (!root) return [];
  const output = [];
  async function walk(directory, relative, depth) {
    if (depth > 4 || output.length > 350) return;
    let entries;
    try { entries = await fs.readdir(directory, { withFileTypes: true }); } catch { return; }
    entries.sort((a, b) => Number(b.isDirectory()) - Number(a.isDirectory()) || a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (ignored.has(entry.name) || entry.name.startsWith(".")) continue;
      const rel = path.join(relative, entry.name).replaceAll("\\", "/");
      output.push({ path: rel, directory: entry.isDirectory() });
      if (entry.isDirectory()) await walk(path.join(directory, entry.name), rel, depth + 1);
      if (output.length > 350) return;
    }
  }
  await walk(path.resolve(root), "", 0);
  return output;
});
ipcMain.handle("project:read", async (_event, root, file) => {
  const full = assertInside(root, file);
  const stat = await fs.stat(full);
  if (!stat.isFile() || stat.size > 2000000) throw new Error("Only files smaller than 2 MB can be opened in the editor.");
  return fs.readFile(full, "utf8");
});
ipcMain.handle("project:write", async (_event, root, file, content) => {
  const full = assertInside(root, file);
  await fs.mkdir(path.dirname(full), { recursive: true });
  await fs.writeFile(full, String(content), "utf8");
  return true;
});
ipcMain.handle("terminal:run", async (_event, root, shell, command) => {
  if (!root) throw new Error("Open a project folder before using the terminal.");
  const cwd = path.resolve(root);
  const isPowerShell = shell === "powershell";
  const executable = isPowerShell ? "powershell.exe" : "cmd.exe";
  const args = isPowerShell
    ? ["-NoLogo", "-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", String(command)]
    : ["/d", "/s", "/c", String(command)];
  return new Promise((resolve, reject) => {
    const child = spawn(executable, args, { cwd, windowsHide: true, shell: false });
    let output = "";
    const append = chunk => { output += chunk.toString(); if (output.length > 60000) output = output.slice(-60000); };
    child.stdout.on("data", append);
    child.stderr.on("data", append);
    const timer = setTimeout(() => { child.kill(); append("\n[Syntaxa] Command timed out after 120 seconds."); }, 120000);
    child.on("error", error => { clearTimeout(timer); reject(error); });
    child.on("close", code => { clearTimeout(timer); resolve({ output, exitCode: code }); });
  });
});
ipcMain.handle("screen:capture", async () => {
  const sources = await desktopCapturer.getSources({ types: ["screen"], thumbnailSize: { width: 1600, height: 1000 } });
  const source = sources[0];
  if (!source || source.thumbnail.isEmpty()) throw new Error("No screen could be captured.");
  return source.thumbnail.toPNG().toString("base64");
});