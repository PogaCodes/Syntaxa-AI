const { app, BrowserWindow, ipcMain, dialog, desktopCapturer, safeStorage, shell } = require("electron");
const path = require("node:path");
const fs = require("node:fs/promises");
const { spawn } = require("node:child_process");
const crypto = require("node:crypto");
const { autoUpdater } = require("electron-updater");
const activeAgents = new Map();

const isDev = !app.isPackaged;
let mainWindow;
let updateStatus = { status: "idle", version: "", percent: 0, message: "" };
const ignored = new Set(["node_modules", ".git", "dist", "release", ".next", ".cache"]);

autoUpdater.autoDownload = false;
autoUpdater.autoInstallOnAppQuit = true;
autoUpdater.allowPrerelease = false;
autoUpdater.logger = console;

function emitUpdateStatus(status, details = {}) {
  updateStatus = { ...updateStatus, ...details, status, checkedAt: Date.now() };
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send("updater:status", updateStatus);
  }
  return updateStatus;
}

async function checkForUpdates() {
  if (!app.isPackaged) {
    return emitUpdateStatus("development", { message: "Updates are checked in installed builds." });
  }
  if (updateStatus.status === "downloading" || updateStatus.status === "downloaded") {
    return updateStatus;
  }
  emitUpdateStatus("checking", { message: "Checking for updates…" });
  try {
    await autoUpdater.checkForUpdates();
    return updateStatus;
  } catch (error) {
    emitUpdateStatus("error", { message: error.message || "Could not check for updates." });
    throw error;
  }
}

function configureAutoUpdater() {
  autoUpdater.on("checking-for-update", () => {
    emitUpdateStatus("checking", { message: "Checking for updates…" });
  });
  autoUpdater.on("update-available", (info) => {
    emitUpdateStatus("available", {
      version: info.version,
      releaseDate: info.releaseDate || null,
      message: "Version " + info.version + " is ready to download."
    });
  });
  autoUpdater.on("update-not-available", (info) => {
    emitUpdateStatus("up-to-date", {
      version: info.version || app.getVersion(),
      percent: 0,
      message: "Syntaxa is up to date."
    });
  });
  autoUpdater.on("download-progress", (progress) => {
    emitUpdateStatus("downloading", {
      version: updateStatus.version,
      percent: Math.max(0, Math.min(100, Math.round(progress.percent || 0))),
      bytesPerSecond: progress.bytesPerSecond || 0,
      message: "Downloading update…"
    });
  });
  autoUpdater.on("update-downloaded", (info) => {
    emitUpdateStatus("downloaded", {
      version: info.version,
      percent: 100,
      message: "Update downloaded. Restart Syntaxa to install it."
    });
  });
  autoUpdater.on("error", (error) => {
    emitUpdateStatus("error", {
      message: error.message || "The update process failed."
    });
  });

  // Give the app window time to load before its first background check.
  const startupCheck = setTimeout(() => {
    checkForUpdates().catch(() => {});
  }, 4500);
  startupCheck.unref?.();

  // Check again periodically while the app remains open.
  const periodicCheck = setInterval(() => {
    if (updateStatus.status !== "downloading" && updateStatus.status !== "downloaded") {
      checkForUpdates().catch(() => {});
    }
  }, 6 * 60 * 60 * 1000);
  periodicCheck.unref?.();
}

function settingsPath() { return path.join(app.getPath("userData"), "settings.json"); }
async function readSettingsFile() {
  try { return JSON.parse(await fs.readFile(settingsPath(), "utf8")); }
  catch {
    return { provider: "groq", groqModel: "openai/gpt-oss-120b", geminiModel: "gemini-3.8-flash", theme: "dark", animations: true, fontSize: 14 };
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
async function resolveWorkspaceFile(root, requested) {
  if (typeof root !== "string" || !root.trim()) throw new Error("Open a project folder first.");
  if (typeof requested !== "string" || !requested.trim()) throw new Error("A project-relative file path is required.");
  const normalized = requested.replace(/\\/g, "/");
  const segments = normalized.split("/");
  if (path.isAbsolute(requested) || /^[a-z]:/i.test(requested) || normalized.includes("\0") ||
      segments.some((segment) => !segment || segment === "." || segment === "..")) {
    throw new Error("Only normal relative paths inside the opened project are allowed.");
  }
  const realRoot = await fs.realpath(root);
  const rootInfo = await fs.stat(realRoot);
  if (!rootInfo.isDirectory()) throw new Error("The opened project is not a directory.");
  let cursor = realRoot;
  for (const segment of segments) {
    cursor = path.join(cursor, segment);
    try {
      const info = await fs.lstat(cursor);
      if (info.isSymbolicLink()) throw new Error("Symbolic links are not allowed in project file operations.");
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
  }
  const full = path.resolve(realRoot, ...segments);
  if (full !== realRoot && !full.startsWith(realRoot + path.sep)) throw new Error("That path is outside the opened project.");
  return full;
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
  const diagnosticPath = path.join(app.getPath("userData"), "renderer-diagnostics.log");
  const writeDiagnostic = (kind, detail) => {
    const line = "[" + new Date().toISOString() + "] " + kind + ": " + String(detail || "No details") + "\\n";
    fs.appendFile(diagnosticPath, line, "utf8").catch(() => {});
  };
  mainWindow.webContents.on("console-message", (_event, details, legacyMessage, legacyLine, legacySource) => {
    const message = details && typeof details === "object"
      ? (details.message || JSON.stringify(details))
      : [details, legacyMessage, legacyLine, legacySource].filter((value) => value !== undefined).join(" | ");
    writeDiagnostic("renderer-console", message);
  });
  mainWindow.webContents.on("did-fail-load", (_event, code, description, url, isMainFrame) => {
    if (isMainFrame && code !== -3) writeDiagnostic("did-fail-load", code + " " + description + " " + url);
  });
  mainWindow.webContents.on("preload-error", (_event, preloadPath, error) => {
    writeDiagnostic("preload-error", preloadPath + " " + (error && (error.stack || error.message) || error));
  });
  mainWindow.webContents.on("render-process-gone", (_event, details) => {
    writeDiagnostic("render-process-gone", JSON.stringify(details));
    dialog.showErrorBox("Syntaxa renderer stopped", "The app's display process stopped unexpectedly. Diagnostic log:\\n" + diagnosticPath + "\\n\\n" + JSON.stringify(details));
  });
  mainWindow.webContents.on("unresponsive", () => writeDiagnostic("unresponsive", "Renderer stopped responding."));
  mainWindow.webContents.on("did-finish-load", () => writeDiagnostic("did-finish-load", mainWindow.webContents.getURL()));
  if (process.argv.includes("--debug-ui")) mainWindow.webContents.openDevTools({ mode: "detach" });

  if (isDev) {
    mainWindow.loadURL("http://127.0.0.1:5173").catch((error) => writeDiagnostic("load-error", error.stack || error.message));
  } else {
    mainWindow.loadFile(path.join(__dirname, "..", "dist", "index.html")).catch((error) => writeDiagnostic("load-error", error.stack || error.message));
  }
}
app.whenReady().then(() => {
  createWindow();
  configureAutoUpdater();
  app.on("activate", () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
app.on("window-all-closed", () => { if (process.platform !== "darwin") app.quit(); });

ipcMain.handle("app:version", () => app.getVersion());
ipcMain.handle("updater:status", () => updateStatus);
ipcMain.handle("updater:check", () => checkForUpdates());
ipcMain.handle("updater:download", async () => {
  if (!app.isPackaged) throw new Error("Updates are available in installed builds only.");
  if (updateStatus.status !== "available") throw new Error("There is no update ready to download.");
  await autoUpdater.downloadUpdate();
  return updateStatus;
});
ipcMain.handle("updater:install", () => {
  if (updateStatus.status !== "downloaded") throw new Error("The update has not finished downloading.");
  autoUpdater.quitAndInstall(false, true);
  return true;
});
ipcMain.handle("settings:get", async () => {
  const value = await readSettingsFile();
  const groqFromEnvironment = Boolean(process.env.GROQ_API_KEY);
  const geminiFromEnvironment = Boolean(process.env.GEMINI_API_KEY);
  return {
    provider: value.provider || "groq",
    groqModel: value.groqModel || "openai/gpt-oss-120b",
    geminiModel: value.geminiModel || "gemini-3.8-flash",
    theme: value.theme || "dark",
    animations: value.animations !== false,
    fontSize: value.fontSize || 14,
    groqConfigured: groqFromEnvironment || Boolean(value.groqKey),
    geminiConfigured: geminiFromEnvironment || Boolean(value.geminiKey),
    groqKeySource: groqFromEnvironment ? "environment" : (value.groqKey ? "device" : "missing"),
    geminiKeySource: geminiFromEnvironment ? "environment" : (value.geminiKey ? "device" : "missing")
  };
});
ipcMain.handle("settings:save", async (_event, updates) => {
  const value = await readSettingsFile();
  ["provider", "groqModel", "geminiModel", "theme", "animations", "fontSize"].forEach(key => {
    if (updates && Object.prototype.hasOwnProperty.call(updates, key)) value[key] = updates[key];
  });
  await writeSettingsFile(value);
  return true;
});
ipcMain.handle("settings:key", async (_event, provider, key) => {
  if (provider !== "groq" && provider !== "gemini") throw new Error("Unknown AI provider.");
  const value = await readSettingsFile();
  if (key && key.trim()) value[provider + "Key"] = encryptKey(key.trim());
  else delete value[provider + "Key"];
  await writeSettingsFile(value);
  return true;
});

async function requestGroq(config, payload) {
  // Environment variables override the encrypted per-device key.
  // GitHub Actions secrets are not automatically available to installed desktop apps.
  const key = process.env.GROQ_API_KEY || decryptKey(config.groqKey);
  if (!key) throw new Error("Groq API key is missing. Add it in Settings → AI providers.");
  const attachments = Array.isArray(payload.attachments) ? payload.attachments : [];
  if (attachments.some((item) => item.kind !== "text")) {
    throw new Error("Image and PDF attachments need the Gemini provider. Switch to Gemini or remove those files.");
  }
  const messages = (payload.messages || []).map((message) => ({ ...message }));
  const fileContext = attachments.map((item) =>
    "\n\n--- Attached file: " + item.name + " ---\n" + String(item.text || "")
  ).join("");
  if (fileContext) {
    const lastUser = [...messages].reverse().find((message) => message.role === "user");
    if (lastUser) lastUser.content = String(lastUser.content || "") + "\n\nRead these attached files as additional context:" + fileContext;
  }
  const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + key },
    body: JSON.stringify({
      model: payload.model || config.groqModel || "openai/gpt-oss-120b",
      messages,
      temperature: 0.3
    })
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error((data.error && data.error.message) || ("Groq request failed (" + response.status + ")."));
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
  for (const attachment of (Array.isArray(payload.attachments) ? payload.attachments : [])) {
    if (attachment.kind === "text") {
      last.parts.push({ text: "\n\n--- Attached file: " + attachment.name + " ---\n" + String(attachment.text || "") });
    } else if (attachment.base64) {
      last.parts.push({
        inlineData: {
          mimeType: attachment.mimeType || "application/octet-stream",
          data: attachment.base64
        }
      });
      last.parts.push({ text: "The previous attachment is " + attachment.name + "." });
    }
  }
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
const CHAT_TEXT_TYPES = {
  txt: "text/plain", md: "text/markdown", markdown: "text/markdown", csv: "text/csv",
  json: "application/json", yaml: "text/yaml", yml: "text/yaml", xml: "application/xml",
  html: "text/html", htm: "text/html", css: "text/css", js: "text/javascript",
  jsx: "text/javascript", ts: "text/typescript", tsx: "text/typescript", mjs: "text/javascript",
  cjs: "text/javascript", py: "text/x-python", java: "text/x-java-source", cs: "text/plain",
  cpp: "text/plain", c: "text/plain", h: "text/plain", hpp: "text/plain", go: "text/plain",
  rs: "text/plain", sh: "text/plain", ps1: "text/plain", sql: "text/plain", log: "text/plain",
  ini: "text/plain", toml: "text/plain", vue: "text/plain", svelte: "text/plain"
};
const CHAT_BINARY_TYPES = {
  png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp",
  gif: "image/gif", pdf: "application/pdf"
};
ipcMain.handle("chat:attach", async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: "Attach files to your chat",
    properties: ["openFile", "multiSelections"],
    filters: [{
      name: "Supported files",
      extensions: [...Object.keys(CHAT_TEXT_TYPES), ...Object.keys(CHAT_BINARY_TYPES)]
    }]
  });
  if (result.canceled) return [];
  if (result.filePaths.length > 5) throw new Error("Attach up to five files at a time.");
  const output = [];
  let totalBytes = 0;
  for (const filePath of result.filePaths) {
    const name = path.basename(filePath);
    const extension = path.extname(name).slice(1).toLowerCase();
    const mimeType = CHAT_TEXT_TYPES[extension] || CHAT_BINARY_TYPES[extension];
    if (!mimeType) throw new Error("Unsupported attachment type: " + name);
    const info = await fs.stat(filePath);
    if (!info.isFile() || info.size === 0) throw new Error(name + " is empty or is not a file.");
    if (info.size > 6 * 1024 * 1024) throw new Error(name + " is larger than the 6 MB per-file limit.");
    totalBytes += info.size;
    if (totalBytes > 12 * 1024 * 1024) throw new Error("The selected files exceed the 12 MB total limit.");
    if (CHAT_TEXT_TYPES[extension]) {
      if (info.size > 1_500_000) throw new Error(name + " is larger than the 1.5 MB text-file limit.");
      const text = await fs.readFile(filePath, "utf8");
      if (text.includes("\0")) throw new Error(name + " does not look like a text file.");
      output.push({ name, mimeType, size: info.size, kind: "text", text });
    } else {
      output.push({
        name, mimeType, size: info.size,
        kind: extension === "pdf" ? "document" : "image",
        base64: (await fs.readFile(filePath)).toString("base64")
      });
    }
  }
  return output;
});
ipcMain.handle("ai:chat", async (_event, payload) => {
  if (!payload || !Array.isArray(payload.messages)) throw new Error("Invalid chat request.");
  const config = await readSettingsFile();
  const provider = payload.provider || config.provider || "groq";
  return provider === "gemini" ? requestGemini(config, payload) : requestGroq(config, payload);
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
  const normalized=String(relativePath||"").replace(/\\/g,"/").toLowerCase();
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
async function runGroqAgent(config, payload, controller) {
  const key = process.env.GROQ_API_KEY || decryptKey(config.groqKey);
  if (!key) throw new Error("Groq API key is missing. Add it in Settings → AI providers.");
  const model = payload.model || config.groqModel || "openai/gpt-oss-120b";
  const messages = [{ role: "system", content: payload.systemPrompt }, ...(payload.messages || []).map(message => ({ role: message.role, content: message.content }))];
  for (let round = 0; round < 12; round++) {
    ensureAgentRunning(controller);
    emitAgent("thinking", { label: round === 0 ? "Planning the task" : "Reviewing tool results", round: round + 1 });
    const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + key },
      body: JSON.stringify({ model, messages, tools: GROQ_AGENT_TOOLS, tool_choice: "auto", parallel_tool_calls: false, temperature: 0.2 }),
      signal: controller.signal
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error((data.error && data.error.message) || ("Groq agent request failed (" + response.status + ")."));
    const message = data.choices && data.choices[0] && data.choices[0].message;
    if (!message) throw new Error("Groq returned an empty agent response.");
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

function assertProjectFolderManageable(current) {
  const relativeInside = (base) => {
    const relative = path.relative(path.resolve(base), current);
    return relative === "" || (relative !== ".." && !relative.startsWith(".." + path.sep) && !path.isAbsolute(relative));
  };
  const volumeRoot = path.parse(current).root;
  const protectedTrees = [
    app.getPath("appData"),
    app.getPath("userData"),
    process.env.WINDIR,
    process.env.ProgramFiles,
    process.env["ProgramFiles(x86)"],
    process.env.ProgramData
  ].filter(Boolean);
  if (current.toLowerCase() === volumeRoot.toLowerCase() ||
      current.toLowerCase() === app.getPath("home").toLowerCase() ||
      protectedTrees.some(relativeInside)) {
    throw new Error("Syntaxa will not rename or move a Windows system, application or home folder.");
  }
}
function normalizeProjectName(value) {
  const name = String(value || "").trim();
  if (!name || name.length > 64 || /[<>:"|?*]/.test(name) || name.includes("/") || name.includes("\\") ||
      /[\x00-\x1F]/.test(name) || /[. ]$/.test(name) ||
      /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(name)) {
    throw new Error("Choose a valid Windows folder name (1–64 characters).");
  }
  return name;
}
ipcMain.handle("project:open", async () => {
  const result = await dialog.showOpenDialog(mainWindow, { properties: ["openDirectory"] });
  return result.canceled ? null : result.filePaths[0];
});
ipcMain.handle("project:create", async (_event, requestedName) => {
  const name = normalizeProjectName(requestedName);
  const result = await dialog.showOpenDialog(mainWindow, {
    title: "Choose where to create your new project",
    properties: ["openDirectory", "createDirectory"]
  });
  if (result.canceled || !result.filePaths[0]) return null;
  const parent = await fs.realpath(result.filePaths[0]);
  const info = await fs.stat(parent);
  if (!info.isDirectory()) throw new Error("Choose a folder to contain the new project.");
  const target = path.join(parent, name);
  try {
    await fs.mkdir(target);
  } catch (error) {
    if (error.code === "EEXIST") throw new Error("A folder with that name already exists here.");
    throw error;
  }
  return target;
});
ipcMain.handle("project:rename", async (_event, root, requestedName) => {
  if (typeof root !== "string" || !root.trim()) throw new Error("Open a project first.");
  const name = normalizeProjectName(requestedName);
  const current = await fs.realpath(root);
  const info = await fs.stat(current);
  if (!info.isDirectory()) throw new Error("That folder cannot be renamed as a project.");
  assertProjectFolderManageable(current);
  const destination = path.join(path.dirname(current), name);
  if (destination.toLowerCase() === current.toLowerCase()) return current;
  try {
    await fs.access(destination);
    throw new Error("A folder with that name already exists.");
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  await fs.rename(current, destination);
  return destination;
});
ipcMain.handle("project:trash", async (_event, root) => {
  if (typeof root !== "string" || !root.trim()) throw new Error("Choose a project folder first.");
  const current = await fs.realpath(root);
  const info = await fs.stat(current);
  if (!info.isDirectory()) throw new Error("That folder is not a project directory.");
  assertProjectFolderManageable(current);
  await shell.trashItem(current);
  return true;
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
  const full = await resolveWorkspaceFile(root, file);
  const stat = await fs.stat(full);
  if (!stat.isFile() || stat.size > 2000000) throw new Error("Only files smaller than 2 MB can be opened in the editor.");
  return fs.readFile(full, "utf8");
});
ipcMain.handle("project:write", async (_event, root, file, content) => {
  const full = await resolveWorkspaceFile(root, file);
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