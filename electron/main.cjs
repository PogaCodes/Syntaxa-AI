const { app, BrowserWindow, ipcMain, dialog, desktopCapturer, safeStorage } = require("electron");
const path = require("node:path");
const fs = require("node:fs/promises");
const { spawn } = require("node:child_process");

const isDev = !app.isPackaged;
let mainWindow;
const ignored = new Set(["node_modules", ".git", "dist", "release", ".next", ".cache"]);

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
  app.on("activate", () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
app.on("window-all-closed", () => { if (process.platform !== "darwin") app.quit(); });

ipcMain.handle("app:version", () => app.getVersion());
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
  return provider === "gemini" ? requestGemini(config, payload) : requestGroq(config, payload);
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