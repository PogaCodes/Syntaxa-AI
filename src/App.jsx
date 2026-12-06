import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Editor from "@monaco-editor/react";
import { AnimatePresence, motion } from "framer-motion";
import {
  Activity, ArrowUp, Bot, Check, ChevronRight, CircleHelp, Code2, Copy, Cpu,
  FileCode2, FileText, Folder, FolderOpen, FolderPlus, History, Image as ImageIcon, LayoutDashboard, Loader2,
  MessageSquare, Monitor, Paperclip, PanelLeftClose, PanelLeftOpen, Pencil, Plus, Save, ScanEye,
  Send, Settings, Shield, Sparkles, Terminal, Trash2, Wrench, X, Zap, Download, RefreshCw,
} from "lucide-react";

/* ------------------------------------------------------------------ */
/* Constants                                                           */
/* ------------------------------------------------------------------ */

const NAV = [
  ["home", "Home", LayoutDashboard],
  ["chat", "AI Chat", MessageSquare],
  ["projects", "Projects", FolderOpen],
  ["agent", "Agent", Bot],
  ["editor", "Code Editor", Code2],
  ["terminal", "Terminal", Terminal],
  ["history", "History", History],
  ["models", "Models", Cpu],
];

const NORMAL_SYSTEM_PROMPT =
  "You are Syntaxa, a helpful senior software engineering assistant. Give accurate, actionable answers and complete code when requested. Be honest about limitations. Never claim to have edited local files unless the app actually applied the edits.";

const STARTERS = [
  ["Build a feature", "Help me plan and implement a feature in my project."],
  ["Debug an error", "Help me understand and fix this error."],
  ["Explain code", "Explain the selected file in plain English."],
  ["Review architecture", "Review my project structure and suggest improvements."],
];

const LANG_BY_EXT = {
  js: "javascript", jsx: "javascript", ts: "typescript", tsx: "typescript",
  html: "html", css: "css", json: "json", py: "python", md: "markdown",
  yml: "yaml", yaml: "yaml", java: "java", cs: "csharp", cpp: "cpp", c: "c",
  go: "go", rs: "rust", sh: "shell", ps1: "powershell", xml: "xml",
};

const CODING_ACTION_RE = /\b(edit|modify|change|update|create|add|implement|fix|refactor|rewrite|remove|delete|write|build)\b/i;
const PROJECT_TARGET_RE = /\b(file|files|folder|project|repository|repo|code|component|function|bug|feature|app|website|script|source|program)\b/i;
const PATH_SEP_RE = /[/\\]/;

/* ------------------------------------------------------------------ */
/* Small utilities                                                     */
/* ------------------------------------------------------------------ */

function localValue(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function persist(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* localStorage can legitimately be unavailable (quota, private mode) */
  }
}

function languageForFile(file) {
  const ext = (file || "").split(".").pop().toLowerCase();
  return LANG_BY_EXT[ext] || "plaintext";
}

function fileName(path) {
  return (path || "").split(PATH_SEP_RE).pop();
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function formatTime(ts) {
  return new Date(ts || Date.now()).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

/* ------------------------------------------------------------------ */
/* Error boundary — keeps one bad render from blanking the whole app   */
/* ------------------------------------------------------------------ */

export class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }
  static getDerivedStateFromError(error) {
    return { error };
  }
  componentDidCatch(error, info) {
    console.error("Syntaxa crashed:", error, info);
  }
  render() {
    if (this.state.error) {
      return (
        <div className="crash-screen" role="alert">
          <CircleHelp size={28} />
          <h2>Something went wrong</h2>
          <p>{this.state.error?.message || "An unexpected error occurred."}</p>
          <button className="primary-btn" onClick={() => this.setState({ error: null })}>
            Try again
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

/* ------------------------------------------------------------------ */
/* Small reusable presentational pieces                                */
/* ------------------------------------------------------------------ */

const IconButton = React.memo(function IconButton({ icon: Icon, label, onClick, disabled, className = "", size = 17 }) {
  return (
    <button
      type="button"
      className={"icon-btn " + className}
      onClick={onClick}
      disabled={disabled}
      title={label}
      aria-label={label}
    >
      <Icon size={size} aria-hidden="true" />
    </button>
  );
});

const Avatar = React.memo(function Avatar({ initials, size = "small" }) {
  return (
    <div className={"avatar " + size} aria-hidden="true">
      {initials || "D"}
    </div>
  );
});

const NavItem = React.memo(function NavItem({ icon: Icon, label, active, collapsed, onClick, tag }) {
  return (
    <button
      type="button"
      className={"nav-item " + (active ? "active" : "")}
      onClick={onClick}
      title={collapsed ? label : undefined}
      aria-current={active ? "page" : undefined}
    >
      <Icon size={17} aria-hidden="true" />
      {!collapsed && <span>{label}</span>}
      {!collapsed && tag && <span className="nav-tag">{tag}</span>}
    </button>
  );
});

function ErrorBanner({ message, onDismiss }) {
  if (!message) return null;
  return (
    <div className="error-banner" role="alert">
      <CircleHelp size={16} aria-hidden="true" />
      <span>{message}</span>
      <button type="button" onClick={onDismiss} aria-label="Dismiss error">
        <X size={15} aria-hidden="true" />
      </button>
    </div>
  );
}

function SectionHeading({ eyebrow, title, right, className = "" }) {
  return (
    <div className={"section-heading dashboard-section-heading " + className}>
      <div>
        <span className="eyebrow">{eyebrow}</span>
        <h2>{title}</h2>
      </div>
      {right}
    </div>
  );
}

function StarterCard({ title, prompt, onSelect }) {
  return (
    <button type="button" className="starter-card" onClick={() => onSelect(prompt)}>
      <span>{title}</span>
      <ChevronRight size={15} className="starter-arrow" aria-hidden="true" />
      <small>{prompt}</small>
    </button>
  );
}

function QuickCard({ icon: Icon, title, description, cta, featured, onClick, kicker }) {
  return (
    <button type="button" className={"quick-card " + (featured ? "quick-card-featured" : "")} onClick={onClick}>
      <div className="quick-card-top">
        <div className="quick-icon"><Icon size={20} aria-hidden="true" /></div>
        {kicker && <span className="quick-kicker">{kicker}</span>}
      </div>
      <h3>{title}</h3>
      <p>{description}</p>
      <span className="quick-link">{cta} <ChevronRight size={15} aria-hidden="true" /></span>
    </button>
  );
}

/* ------------------------------------------------------------------ */
/* Rich chat rendering                                                 */
/* ------------------------------------------------------------------ */


function InlineMarkdown({ text }) {
  const source = String(text || "");
  const tokenPattern = /(\`[^\`]+\`|\*\*.+?\*\*|~~.+?~~|\*[^*]+\*|\[[^\]]+\]\(https?:\/\/[^)\s]+\))/g;
  const nodes = [];
  let cursor = 0;
  let match;
  let key = 0;
  while ((match = tokenPattern.exec(source)) !== null) {
    if (match.index > cursor) nodes.push(source.slice(cursor, match.index));
    const token = match[0];
    if (token.startsWith("\`")) {
      nodes.push(<code className="inline-code" key={key++}>{token.slice(1, -1)}</code>);
    } else if (token.startsWith("**")) {
      nodes.push(<strong key={key++}>{token.slice(2, -2)}</strong>);
    } else if (token.startsWith("~~")) {
      nodes.push(<del key={key++}>{token.slice(2, -2)}</del>);
    } else if (token.startsWith("*")) {
      nodes.push(<em key={key++}>{token.slice(1, -1)}</em>);
    } else {
      const link = token.match(/^\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)$/);
      nodes.push(link
        ? <a key={key++} href={link[2]} target="_blank" rel="noopener noreferrer">{link[1]}</a>
        : token);
    }
    cursor = tokenPattern.lastIndex;
  }
  if (cursor < source.length) nodes.push(source.slice(cursor));
  return nodes;
}

function CodeBlock({ language, code }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1400);
    } catch {
      setCopied(false);
    }
  };
  return (
    <div className="rich-code-block">
      <div className="rich-code-toolbar">
        <span>{language || "code"}</span>
        <button type="button" onClick={copy} aria-label="Copy code">
          {copied ? <Check size={13} /> : <Copy size={13} />}
          {copied ? "Copied" : "Copy code"}
        </button>
      </div>
      <pre><code>{code}</code></pre>
    </div>
  );
}

function RichMessage({ content }) {
  const lines = String(content || "").replace(/\r/g, "").split("\n");
  const blocks = [];
  let paragraph = [];
  let listItems = [];
  let listType = "";
  let codeLines = [];
  let codeLanguage = "";
  let inCode = false;
  let key = 0;

  const flushParagraph = () => {
    if (!paragraph.length) return;
    blocks.push(<p key={key++}><InlineMarkdown text={paragraph.join(" ")} /></p>);
    paragraph = [];
  };
  const flushList = () => {
    if (!listItems.length) return;
    const Tag = listType === "ol" ? "ol" : "ul";
    blocks.push(<Tag key={key++}>{listItems.map((item, index) => <li key={index}><InlineMarkdown text={item} /></li>)}</Tag>);
    listItems = [];
    listType = "";
  };
  const flushText = () => { flushParagraph(); flushList(); };

  for (const line of lines) {
    const fence = line.match(/^\s*\`\`\`\s*([\w.+-]*)\s*$/);
    if (inCode) {
      if (fence) {
        blocks.push(<CodeBlock key={key++} language={codeLanguage} code={codeLines.join("\n")} />);
        codeLines = [];
        codeLanguage = "";
        inCode = false;
      } else {
        codeLines.push(line);
      }
      continue;
    }
    if (fence) {
      flushText();
      inCode = true;
      codeLanguage = fence[1] || "text";
      continue;
    }
    if (!line.trim()) {
      flushText();
      continue;
    }
    const heading = line.match(/^(#{1,3})\s+(.+)$/);
    if (heading) {
      flushText();
      const Tag = heading[1].length === 1 ? "h2" : heading[1].length === 2 ? "h3" : "h4";
      blocks.push(<Tag key={key++}><InlineMarkdown text={heading[2]} /></Tag>);
      continue;
    }
    if (/^\s*(---+|\*\*\*+)\s*$/.test(line)) {
      flushText();
      blocks.push(<hr key={key++} />);
      continue;
    }
    const quote = line.match(/^\s*>\s?(.*)$/);
    if (quote) {
      flushText();
      blocks.push(<blockquote key={key++}><InlineMarkdown text={quote[1]} /></blockquote>);
      continue;
    }
    const bullet = line.match(/^\s*[-*+]\s+(.+)$/);
    const numbered = line.match(/^\s*\d+[.)]\s+(.+)$/);
    if (bullet || numbered) {
      flushParagraph();
      const nextType = numbered ? "ol" : "ul";
      if (listType && listType !== nextType) flushList();
      listType = nextType;
      listItems.push((bullet || numbered)[1]);
      continue;
    }
    flushList();
    paragraph.push(line.trim());
  }
  flushText();
  if (inCode) blocks.push(<CodeBlock key={key++} language={codeLanguage} code={codeLines.join("\n")} />);
  return <div className="rich-message">{blocks}</div>;
}

function conversationTitle(messages) {
  const first = (messages || []).find((message) => message.role === "user");
  return String(first?.content || "Untitled conversation").replace(/\s+/g, " ").trim().slice(0, 76);
}

/* ------------------------------------------------------------------ */
/* Main component                                                      */
/* ------------------------------------------------------------------ */

export default function App() {
  const [page, setPage] = useState("home");
  const [settings, setSettings] = useState({
    provider: "groq", groqModel: "openai/gpt-oss-120b", geminiModel: "gemini-3.8-flash",
    theme: "dark", animations: true, fontSize: 14, groqConfigured: false, geminiConfigured: false,
  });
  const [keys, setKeys] = useState({ groq: "", gemini: "" });
  const [project, setProject] = useState(() => { const value = localValue("syntaxa.project", ""); return typeof value === "string" ? value : ""; });
  const [files, setFiles] = useState([]);
  const [selectedFile, setSelectedFile] = useState("");
  const [content, setContent] = useState("");
  const [savedContent, setSavedContent] = useState("");
  const [messages, setMessages] = useState(() => {
    const value = localValue("syntaxa.messages", []);
    return Array.isArray(value) ? value.filter((item) => item && typeof item === "object" && (item.role === "user" || item.role === "assistant")) : [];
  });
  const [conversations, setConversations] = useState(() => {
    const value = localValue("syntaxa.conversations", []);
    return Array.isArray(value) ? value.filter((item) => item && typeof item === "object" && typeof item.id === "string" && Array.isArray(item.messages)) : [];
  });
  const [activeConversationId, setActiveConversationId] = useState(() => localValue("syntaxa.activeConversationId", "session-" + Date.now()));
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [shell, setShell] = useState("cmd");
  const [command, setCommand] = useState("");
  const [terminalText, setTerminalText] = useState("Syntaxa Terminal\nOpen a project folder to begin.\n");
  const [profile, setProfile] = useState(() => {
    const value = localValue("syntaxa.profile", {});
    return { name: "Developer", initials: "D", ...(value && typeof value === "object" ? value : {}) };
  });
  const [version, setVersion] = useState("0.1.0");
  const [collapsed, setCollapsed] = useState(false);
  const [agentEvents, setAgentEvents] = useState([]);
  const [agentRunning, setAgentRunning] = useState(false);
  const [liveFile, setLiveFile] = useState("");
  const [liveContent, setLiveContent] = useState("");
  const [copiedIndex, setCopiedIndex] = useState(-1);
  const [updateStatus, setUpdateStatus] = useState({ status: "idle", version: "", percent: 0, message: "" });

  // State used by the chat and project-management UI.
  const [activeTitle, setActiveTitle] = useState("");
  const [pendingAttachments, setPendingAttachments] = useState([]);
  const [recentProjects, setRecentProjects] = useState(() => {
    const stored = localValue("syntaxa.recentProjects", []);
    return Array.isArray(stored) ? stored.filter((item) => item && typeof item.path === "string") : [];
  });

  // Refs so the async send()/agent-event handler always see current values
  // without having to re-subscribe effects or re-create send() every render.
  const messagesRef = useRef(messages);
  messagesRef.current = messages;
  const projectRef = useRef(project);
  const selectedFileRef = useRef(selectedFile);
  const contentRef = useRef(content);
  const savedContentRef = useRef(savedContent);
  projectRef.current = project;
  selectedFileRef.current = selectedFile;
  contentRef.current = content;
  savedContentRef.current = savedContent;

  const dirty = content !== savedContent;
  const ready = settings.provider === "gemini" ? settings.geminiConfigured : settings.groqConfigured;
  const currentNav = useMemo(() => NAV.find((n) => n[0] === page), [page]);
  const rootName = useMemo(() => (project ? fileName(project) : ""), [project]);

  const sidebarConversations = useMemo(() => {
    const current = messages.length ? [{
      id: activeConversationId,
      title: activeTitle || conversationTitle(messages),
      updatedAt: messages[messages.length - 1]?.time || Date.now(),
      messages,
    }] : [];
    return current
      .concat(conversations.filter((item) => item && item.id !== activeConversationId))
      .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  }, [messages, conversations, activeConversationId, activeTitle]);

  /* --------------------------- lifecycle --------------------------- */

  useEffect(() => {
    if (window.syntaxa) {
      window.syntaxa.getSettings().then(setSettings).catch((e) => setError(e.message));
      window.syntaxa.getVersion().then(setVersion).catch(() => {});
    }
    if (!window.syntaxa?.getUpdateStatus) return undefined;
    let active = true;
    const unsubscribe = window.syntaxa.onUpdateStatus?.((status) => {
      if (active) setUpdateStatus(status);
    });
    window.syntaxa.getUpdateStatus().then((status) => {
      if (active) setUpdateStatus(status);
    }).catch(() => {});
    return () => {
      active = false;
      unsubscribe?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => { persist("syntaxa.project", project); }, [project]);
  useEffect(() => { persist("syntaxa.messages", messages.slice(-120)); }, [messages]);
  useEffect(() => { persist("syntaxa.conversations", conversations.slice(0, 100)); }, [conversations]);
  useEffect(() => { persist("syntaxa.recentProjects", recentProjects.slice(0, 20)); }, [recentProjects]);
  useEffect(() => { persist("syntaxa.activeConversationId", activeConversationId); }, [activeConversationId]);
  useEffect(() => { persist("syntaxa.profile", profile); }, [profile]);
  useEffect(() => { document.documentElement.dataset.theme = settings.theme || "light"; }, [settings.theme]);

  const refresh = useCallback(async (root = projectRef.current) => {
    if (!root || !window.syntaxa) return;
    try {
      setFiles(await window.syntaxa.listFiles(root));
    } catch (e) {
      setError(e.message);
    }
  }, []);

  useEffect(() => {
    if (project) refresh(project);
    // Only run once on mount with whatever project was restored from storage.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!window.syntaxa?.onAgentEvent) return undefined;
    return window.syntaxa.onAgentEvent(async (event) => {
      setAgentEvents((prev) => prev.concat([event]).slice(-40));
      if (event.event === "file_changed") {
        const root = projectRef.current;
        if (root) {
          try {
            const latest = await window.syntaxa.readFile(root, event.path);
            setLiveFile(event.path);
            setLiveContent(latest);
            setFiles(await window.syntaxa.listFiles(root));
            if (selectedFileRef.current === event.path) {
              setContent(latest);
              setSavedContent(latest);
            }
          } catch (e) {
            setError(e.message);
          }
        }
      }
      if (event.event === "task_finished" || event.event === "task_error") setAgentRunning(false);
    });
  }, []);

  /* ----------------------------- actions ---------------------------- */

  const activateProject = useCallback(async (root) => {
    if (!root) return false;
    setRecentProjects((previous) => [
      { path: root, name: fileName(root), lastOpened: Date.now() },
      ...previous.filter((item) => item.path !== root),
    ].slice(0, 20));
    if (projectRef.current && projectRef.current !== root && savedContentRef.current !== contentRef.current && selectedFileRef.current) {
      const proceed = window.confirm("Your editor has unsaved changes. Switch projects anyway?");
      if (!proceed) return false;
    }
    projectRef.current = root;
    setProject(root);
    setFiles([]);
    setSelectedFile("");
    selectedFileRef.current = "";
    setContent("");
    setSavedContent("");
    contentRef.current = "";
    savedContentRef.current = "";
    await refresh(root);
    setPage("projects");
    setError("");
    return true;
  }, [refresh]);

  const chooseProject = useCallback(async () => {
    if (!window.syntaxa) { setError("Launch Syntaxa as a desktop app to open a project folder."); return; }
    try {
      const root = await window.syntaxa.openProject();
      if (root) await activateProject(root);
    } catch (e) {
      setError(e.message);
    }
  }, [activateProject]);

  const createProject = useCallback(async () => {
    const name = window.prompt("Name your new project folder:");
    if (!name || !name.trim()) return;
    try {
      const root = await window.syntaxa.createProject(name);
      if (root) await activateProject(root);
    } catch (e) {
      setError(e.message);
    }
  }, [activateProject]);

  const renameProject = useCallback(async (root) => {
    const currentName = fileName(root);
    const name = window.prompt("Rename project folder:", currentName);
    if (!name || !name.trim() || name.trim() === currentName) return;
    if (root === project && dirty && !window.confirm("The editor has unsaved changes. Rename the project folder and keep those changes in the editor?")) return;
    try {
      const renamed = await window.syntaxa.renameProject(root, name);
      setRecentProjects((previous) => [{
        path: renamed, name: fileName(renamed), lastOpened: Date.now(),
      }, ...previous.filter((item) => item.path !== root && item.path !== renamed)].slice(0, 20));
      if (root === project) {
        projectRef.current = renamed;
        setProject(renamed);
        await refresh(renamed);
      }
      setError("");
    } catch (e) {
      setError(e.message);
    }
  }, [project, dirty, refresh]);

  const deleteProject = useCallback(async (root) => {
    const currentName = fileName(root);
    const active = root === project;
    const warning = active && dirty
      ? "This project has unsaved editor changes. Move " + currentName + " to the Windows Recycle Bin anyway?"
      : "Move the entire project folder " + currentName + " to the Windows Recycle Bin?";
    if (!window.confirm(warning)) return;
    try {
      await window.syntaxa.trashProject(root);
      setRecentProjects((previous) => previous.filter((item) => item.path !== root));
      if (active) {
        projectRef.current = "";
        setProject("");
        setFiles([]);
        setSelectedFile("");
        selectedFileRef.current = "";
        setContent("");
        setSavedContent("");
        contentRef.current = "";
        savedContentRef.current = "";
      }
      setError("");
    } catch (e) {
      setError(e.message);
    }
  }, [project, dirty]);

  const removeRecentProject = useCallback((root) => {
    setRecentProjects((previous) => previous.filter((item) => item.path !== root));
  }, []);

  const attachFiles = useCallback(async () => {
    try {
      const selected = await window.syntaxa.attachFiles();
      if (!selected.length) return;
      if (pendingAttachments.length + selected.length > 5) {
        setError("A chat can contain up to five attached files.");
        setPendingAttachments((previous) => [...previous, ...selected].slice(0, 5));
        return;
      }
      setPendingAttachments((previous) => [...previous, ...selected]);
      setError("");
    } catch (e) {
      setError(e.message);
    }
  }, [pendingAttachments.length]);

  const openFile = useCallback(async (file) => {
    try {
      const text = await window.syntaxa.readFile(project, file);
      setSelectedFile(file);
      setContent(text);
      setSavedContent(text);
      setPage("editor");
      setError("");
    } catch (e) {
      setError(e.message);
    }
  }, [project]);

  const saveFile = useCallback(async () => {
    try {
      await window.syntaxa.writeFile(project, selectedFileRef.current, contentRef.current);
      setSavedContent(contentRef.current);
      await refresh();
      setError("");
    } catch (e) {
      setError(e.message);
    }
  }, [project, refresh]);

  const send = useCallback(async (text, options = {}) => {
    const prompt = (text ?? "").trim();
    const attachments = Array.isArray(options.attachments) ? options.attachments : pendingAttachments;
    if ((!prompt && !attachments.length) || busy) return;
    if (!window.syntaxa) { setError("Launch Syntaxa as a desktop app to use local tools."); return; }

    const userPrompt = prompt || "Please review the attached file(s).";
    const codingAction = CODING_ACTION_RE.test(userPrompt);
    const projectTarget = PROJECT_TARGET_RE.test(userPrompt);
    const agent = Boolean(options.agent) || (codingAction && projectTarget);
    if (agent && page !== "agent") setPage("agent");

    const attachmentMetadata = attachments.map(({ name, mimeType, size, kind }) => ({ name, mimeType, size, kind }));
    const next = messages.concat([{
      role: "user", content: userPrompt, time: Date.now(), attachments: attachmentMetadata
    }]);
    messagesRef.current = next;
    setMessages(next);
    setInput("");
    setPendingAttachments([]);
    setBusy(true);
    setError("");

    const provider = options.provider || settings.provider;
    const model = provider === "gemini" ? settings.geminiModel : settings.groqModel;

    async function runRequest(conversation) {
      try {
        if (agent) {
          if (!projectRef.current) {
            setMessages((old) => old.concat([{
              role: "assistant",
              content: "Open a project folder first so I can inspect and edit real files. You can still ask me general coding questions in AI Chat.",
              time: Date.now(),
            }]));
            return;
          }
          if (attachments.some((item) => item.kind !== "text")) {
            throw new Error("The Code Agent can use text and code attachments. For image or PDF analysis, switch to Chat mode with Gemini.");
          }
          if (savedContentRef.current !== contentRef.current && selectedFileRef.current) {
            const shouldSave = window.confirm("The selected editor file has unsaved changes. Save them before the agent starts?");
            if (!shouldSave) throw new Error("Agent task cancelled so your unsaved editor changes are not overwritten.");
            await saveFile();
          }
          const agentMessages = conversation.slice(-24).map((m) => ({ role: m.role, content: m.content }));
          const lastUser = [...agentMessages].reverse().find((m) => m.role === "user");
          if (lastUser && attachments.length) {
            lastUser.content += "\n\nAttached file contents:\n" + attachments.map((item) =>
              "--- " + item.name + " ---\n" + String(item.text || "")
            ).join("\n\n");
          }
          setAgentEvents([]);
          setLiveFile("");
          setLiveContent("");
          setAgentRunning(true);
          const answer = await window.syntaxa.runAgent({
            provider, model, project: projectRef.current,
            selectedFile: selectedFileRef.current || "",
            selectedContent: selectedFileRef.current ? contentRef.current : "",
            messages: agentMessages,
          });
          setMessages((old) => old.concat([{ role: "assistant", content: answer, time: Date.now() }]));
          await refresh(projectRef.current);
        } else {
          const tree = files.map((f) => (f.directory ? "[folder] " : "[file] ") + f.path).join("\n");
          const context = projectRef.current
            ? "\n\nOpened project: " + projectRef.current + "\nProject tree:\n" + tree +
              (selectedFileRef.current
                ? "\n\nSelected file: " + selectedFileRef.current + "\nCurrent contents:\n" + contentRef.current.slice(0, 16000)
                : "")
            : "";
          const history = [{ role: "system", content: NORMAL_SYSTEM_PROMPT + context }]
            .concat(conversation.slice(-24).map((m) => ({ role: m.role, content: m.content })));
          const answer = await window.syntaxa.chat({
            provider, model, messages: history,
            imageBase64: options.imageBase64,
            attachments: attachments.map(({ name, mimeType, kind, text, base64 }) => ({ name, mimeType, kind, text, base64 })),
          });
          setMessages((old) => old.concat([{ role: "assistant", content: answer, time: Date.now() }]));
        }
      } catch (e) {
        setMessages((old) => old.concat([{ role: "assistant", content: "I couldn't complete that request: " + e.message, time: Date.now() }]));
        setError(e.message);
      } finally {
        setBusy(false);
        setAgentRunning(false);
      }
    }
    void runRequest(next);
  }, [busy, page, settings.provider, settings.geminiModel, settings.groqModel, files, saveFile, refresh, messages, pendingAttachments]);

  const vision = useCallback(async () => {
    if (!window.syntaxa) { setError("Launch Syntaxa as a desktop app to capture the screen."); return; }
    if (!window.confirm("Capture your current screen and send it to Gemini for analysis?")) return;
    try {
      const imageBase64 = await window.syntaxa.captureScreen();
      setPage("chat");
      await send("Inspect this screenshot. Explain visible UI problems and recommend specific fixes.", { provider: "gemini", imageBase64 });
    } catch (e) {
      setError(e.message);
    }
  }, [send]);

  const runCommand = useCallback(async () => {
    if (!project) { setError("Open a project folder before using the terminal."); return; }
    const current = command.trim();
    if (!current) return;
    if (!window.confirm(`Run this command in the opened project?\n\n${current}`)) return;
    setCommand("");
    setTerminalText((v) => v + "\n> " + current + "\n");
    try {
      const result = await window.syntaxa.runCommand(project, shell, current);
      setTerminalText((v) => v + result.output + "\n[exit code: " + result.exitCode + "]\n");
    } catch (e) {
      setTerminalText((v) => v + e.message + "\n");
    }
  }, [project, command, shell]);

  const saveSettings = useCallback(async () => {
    try {
      await window.syntaxa.saveSettings(settings);
      if (keys.groq.trim()) await window.syntaxa.saveApiKey("groq", keys.groq);
      if (keys.gemini.trim()) await window.syntaxa.saveApiKey("gemini", keys.gemini);
      setKeys({ groq: "", gemini: "" });
      setSettings(await window.syntaxa.getSettings());
      setError("");
    } catch (e) {
      setError(e.message);
    }
  }, [settings, keys]);

  const newChat = useCallback(() => {
    const current = messagesRef.current;
    if (current.length) {
      const id = activeConversationId || ("conversation-" + Date.now());
      const record = {
        id,
        title: activeTitle || conversationTitle(current),
        updatedAt: current[current.length - 1]?.time || Date.now(),
        messages: current,
      };
      setConversations((previous) => [record, ...previous.filter((item) => item.id !== id)].slice(0, 100));
    }
    messagesRef.current = [];
    setMessages([]);
    setActiveConversationId("session-" + Date.now());
    setActiveTitle("");
    setPendingAttachments([]);
    setPage("chat");
    setError("");
  }, [activeConversationId, activeTitle]);

  const restoreConversation = useCallback((conversation) => {
    const current = messagesRef.current;
    if (current.length && activeConversationId !== conversation.id) {
      const id = activeConversationId || ("conversation-" + Date.now());
      const record = {
        id,
        title: activeTitle || conversationTitle(current),
        updatedAt: current[current.length - 1]?.time || Date.now(),
        messages: current,
      };
      setConversations((previous) => [record, ...previous.filter((item) => item.id !== id)].slice(0, 100));
    }
    const restored = Array.isArray(conversation.messages) ? conversation.messages : [];
    messagesRef.current = restored;
    setMessages(restored);
    setActiveConversationId(conversation.id);
    setActiveTitle(conversation.title || "");
    setPendingAttachments([]);
    setPage("chat");
    setError("");
  }, [activeConversationId, activeTitle]);

  const clearHistory = useCallback(() => {
    messagesRef.current = [];
    setMessages([]);
    setConversations([]);
    setActiveConversationId("session-" + Date.now());
    setActiveTitle("");
    setPendingAttachments([]);
    setError("");
  }, []);

  const renameConversation = useCallback((conversation) => {
    const nextTitle = window.prompt("Rename this conversation:", conversation.title || "New chat");
    if (!nextTitle || !nextTitle.trim()) return;
    const title = nextTitle.trim().slice(0, 76);
    if (conversation.id === activeConversationId) setActiveTitle(title);
    setConversations((previous) => previous.map((item) =>
      item.id === conversation.id ? { ...item, title } : item
    ));
  }, [activeConversationId]);

  const deleteConversation = useCallback((conversation) => {
    if (!window.confirm("Delete the conversation: " + (conversation.title || "New chat") + "?")) return;
    if (conversation.id === activeConversationId) {
      messagesRef.current = [];
      setMessages([]);
      setConversations((previous) => previous.filter((item) => item.id !== conversation.id));
      setActiveConversationId("session-" + Date.now());
      setActiveTitle("");
      setPendingAttachments([]);
    } else {
      setConversations((previous) => previous.filter((item) => item.id !== conversation.id));
    }
  }, [activeConversationId]);

  const checkForUpdates = useCallback(() => {
    window.syntaxa?.checkForUpdates?.().catch((e) => setError(e.message));
  }, []);

  const downloadUpdate = useCallback(() => {
    window.syntaxa?.downloadUpdate?.().catch((e) => setError(e.message));
  }, []);

  const installUpdate = useCallback(() => {
    window.syntaxa?.installUpdate?.().catch((e) => setError(e.message));
  }, []);

  const copyMessage = useCallback((text, index) => {
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedIndex(index);
    setTimeout(() => setCopiedIndex(-1), 1000);
  }, []);

  /* ------------------------------ render ----------------------------- */

  return (
    <ErrorBoundary>
      <div className="app-shell">
        <aside className={"sidebar " + (collapsed ? "collapsed" : "")} aria-label="Primary navigation">
          <div className="brand-row">
            <div className="brand-mark" aria-hidden="true">{"</>"}</div>
            {!collapsed && (
              <div className="brand-copy">
                <b>SYNTAXA</b>
                <span>AI Developer</span>
              </div>
            )}
            <IconButton
              icon={collapsed ? PanelLeftOpen : PanelLeftClose}
              label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
              className="collapse-btn"
              onClick={() => setCollapsed((v) => !v)}
              size={16}
            />
          </div>

          <button type="button" className="new-chat" onClick={newChat}>
            <Plus size={16} aria-hidden="true" />
            {!collapsed && "New conversation"}
          </button>

          {!collapsed && <div className="nav-label">Workspace</div>}
          <nav className="nav-list">
            {NAV.map(([id, label, Icon]) => (
              <NavItem
                key={id}
                icon={Icon}
                label={label}
                active={page === id}
                collapsed={collapsed}
                onClick={() => setPage(id)}
                tag={id === "agent" ? "Live" : null}
              />
            ))}
          </nav>

          {!collapsed && (
            <section className="sidebar-chats" aria-label="Recent conversations">
              <div className="sidebar-section-heading">
                <span>Recent chats</span>
                <button type="button" onClick={newChat} title="New chat" aria-label="New chat"><Plus size={14} /></button>
              </div>
              <div className="sidebar-chat-list">
                {sidebarConversations.slice(0, 9).map((conversation) => (
                  <div className={"sidebar-chat-row " + (conversation.id === activeConversationId ? "active" : "")} key={conversation.id}>
                    <button
                      type="button"
                      className="sidebar-chat-open"
                      onClick={() => conversation.id === activeConversationId ? setPage("chat") : restoreConversation(conversation)}
                      title={conversation.title}
                    >
                      <MessageSquare size={14} aria-hidden="true" />
                      <span>{conversation.title || "New chat"}</span>
                    </button>
                    <div className="sidebar-chat-actions">
                      <button type="button" title="Rename chat" aria-label="Rename chat" onClick={() => renameConversation(conversation)}><Pencil size={12} /></button>
                      <button type="button" title="Delete chat" aria-label="Delete chat" onClick={() => deleteConversation(conversation)}><Trash2 size={12} /></button>
                    </div>
                  </div>
                ))}
                {sidebarConversations.length === 0 && <div className="sidebar-chat-empty">Your chats will appear here.</div>}
              </div>
            </section>
          )}

          <div className="sidebar-bottom">
            <NavItem icon={Settings} label="Settings" active={page === "settings"} collapsed={collapsed} onClick={() => setPage("settings")} />
            <button type="button" className={"nav-item " + (page === "account" ? "active" : "")} onClick={() => setPage("account")}>
              <Avatar initials={profile.initials} size="small" />
              {!collapsed && "Account"}
            </button>
            {!collapsed && (
              <div className="sidebar-status">
                <span className="status-dot" aria-hidden="true" /> Local workspace <span className="version">v{version}</span>
              </div>
            )}
          </div>
        </aside>

        <main className="main-area">
          <header className="topbar">
            <div className="breadcrumbs">
              <span>Syntaxa</span>
              <ChevronRight size={14} aria-hidden="true" />
              <b>{currentNav ? currentNav[1] : page}</b>
              {rootName && (
                <>
                  <ChevronRight size={14} aria-hidden="true" />
                  <span>{rootName}</span>
                </>
              )}
            </div>
            <div className="top-actions">
              <div className={"provider-pill " + (ready ? "connected" : "")}>
                <span className="status-dot" aria-hidden="true" />
                {settings.provider === "gemini" ? "Gemini" : "Groq"}
              </div>
              {updateStatus.status === "available" && (
                <button type="button" className="update-action available" onClick={downloadUpdate}>
                  <Download size={14} aria-hidden="true" /> Update {updateStatus.version}
                </button>
              )}
              {updateStatus.status === "downloading" && (
                <button type="button" className="update-action" disabled>
                  <Loader2 className="spin" size={14} aria-hidden="true" /> Downloading {updateStatus.percent}%
                </button>
              )}
              {updateStatus.status === "downloaded" && (
                <button type="button" className="update-action ready" onClick={installUpdate}>
                  <RefreshCw size={14} aria-hidden="true" /> Restart to update
                </button>
              )}
              {updateStatus.status === "checking" && (
                <span className="update-checking"><Loader2 className="spin" size={13} aria-hidden="true" /> Checking updates</span>
              )}
              {updateStatus.status === "error" && (
                <button type="button" className="update-action" onClick={checkForUpdates} title={updateStatus.message}>
                  <RefreshCw size={13} aria-hidden="true" /> Retry update check
                </button>
              )}
              {(!["available", "downloading", "downloaded", "checking", "error"].includes(updateStatus.status)) && (
                <IconButton icon={RefreshCw} label="Check for updates" onClick={checkForUpdates} />
              )}
              <IconButton icon={ScanEye} label="Analyze screen with Gemini" onClick={vision} />
              <button type="button" className="open-project-btn" onClick={chooseProject}>
                <FolderOpen size={15} aria-hidden="true" /> Open project
              </button>
            </div>
          </header>

          <div className="content">
            <ErrorBanner message={error} onDismiss={() => setError("")} />

            <AnimatePresence mode="wait">
              {page === "home" && (
                <HomePage
                  key="home"
                  settings={settings}
                  profile={profile}
                  project={project}
                  rootName={rootName}
                  files={files}
                  agentEvents={agentEvents}
                  setPage={setPage}
                  chooseProject={chooseProject}
                />
              )}

              {(page === "chat" || page === "agent") && (
                <ChatPage
                  key="chat"
                  page={page}
                  settings={settings}
                  setSettings={setSettings}
                  messages={messages}
                  busy={busy}
                  profile={profile}
                  input={input}
                  setInput={setInput}
                  send={send}
                  newChat={newChat}
                  setPage={setPage}
                  rootName={rootName}
                  pendingAttachments={pendingAttachments}
                  attachFiles={attachFiles}
                  removeAttachment={(index) => setPendingAttachments((previous) => previous.filter((_, i) => i !== index))}
                  agentRunning={agentRunning}
                  agentEvents={agentEvents}
                  liveFile={liveFile}
                  liveContent={liveContent}
                  copiedIndex={copiedIndex}
                  copyMessage={copyMessage}
                />
              )}

              {(page === "projects" || page === "editor") && (
                <ProjectsPage
                  key="projects"
                  page={page}
                  project={project}
                  files={files}
                  selectedFile={selectedFile}
                  content={content}
                  dirty={dirty}
                  settings={settings}
                  chooseProject={chooseProject}
                  openFile={openFile}
                  saveFile={saveFile}
                  setContent={setContent}
                  refresh={refresh}
                  rootName={rootName}
                  recentProjects={recentProjects}
                  createProject={createProject}
                  activateProject={activateProject}
                  renameProject={renameProject}
                  deleteProject={deleteProject}
                  removeRecentProject={removeRecentProject}
                />
              )}

              {page === "terminal" && (
                <TerminalPage
                  key="terminal"
                  project={project}
                  shell={shell}
                  setShell={setShell}
                  terminalText={terminalText}
                  setTerminalText={setTerminalText}
                  command={command}
                  setCommand={setCommand}
                  runCommand={runCommand}
                />
              )}

              {page === "settings" && (
                <SettingsPage
                  key="settings"
                  settings={settings}
                  setSettings={setSettings}
                  keys={keys}
                  setKeys={setKeys}
                  saveSettings={saveSettings}
                />
              )}

              {page === "account" && (
                <AccountPage key="account" profile={profile} setProfile={setProfile} />
              )}

              {page === "models" && (
                <ModelsPage key="models" settings={settings} setSettings={setSettings} setPage={setPage} />
              )}

              {page === "history" && (
                <HistoryPage
                  key="history"
                  conversations={conversations}
                  newChat={newChat}
                  restoreConversation={restoreConversation}
                  clearHistory={clearHistory}
                  renameConversation={renameConversation}
                  deleteConversation={deleteConversation}
                />
              )}
            </AnimatePresence>
          </div>

          <footer className="statusbar">
            <div>
              <span className="status-dot" aria-hidden="true" />
              {project ? "Project open" : "No project opened"}
              <span className="status-separator">|</span>
              {settings.provider === "gemini" ? "Google Gemini" : "Groq"}
            </div>
            <div>
              <span>SYNTAXA AI</span>
              <span className="status-separator">|</span>
              <span>Since 2026</span>
            </div>
          </footer>
        </main>
      </div>
    </ErrorBoundary>
  );
}

/* ------------------------------------------------------------------ */
/* Page components                                                      */
/* ------------------------------------------------------------------ */

const pageMotion = {
  initial: { opacity: 0, y: 8 },
  animate: { opacity: 1, y: 0 },
  exit: { opacity: 0, y: -5 },
};

function HomePage({ settings, profile, project, rootName, files, agentEvents, setPage, chooseProject }) {
  const firstName = (profile.name || "Developer").split(" ")[0];
  return (
    <motion.div className="page home-page" {...pageMotion} transition={{ duration: settings.animations ? 0.18 : 0 }}>
      <section className="home-hero">
        <div className="home-hero-copy">
          <div className="eyebrow">Syntaxa Studio</div>
          <h1>Good to see you, <span>{firstName}.</span></h1>
          <p>Your workspace is ready. What are we building today?</p>
          <div className="hero-actions">
            <button type="button" className="primary-btn" onClick={() => setPage("agent")}><Bot size={16} aria-hidden="true" /> Start coding task</button>
            <button type="button" className="secondary-btn" onClick={() => setPage("chat")}><MessageSquare size={16} aria-hidden="true" /> Ask Syntaxa</button>
          </div>
        </div>
        <div className="home-hero-mark" aria-hidden="true">
          <div className="home-mark-symbol">{"</>"}</div>
          <div className="home-mark-word">SYNTAXA <span>AI</span></div>
          <small>Build, debug, create</small>
        </div>
      </section>

      <div className="dashboard-layout">
        <div className="dashboard-main">
          <SectionHeading eyebrow="Get started" title="Choose your next move" right={<span className="muted small-text">Your tools, one place</span>} />
          <div className="quick-grid">
            <QuickCard icon={Bot} featured kicker="Most capable" title="Code with Agent" cta="Start an agent task"
              description="Let Syntaxa inspect your project, edit files live and run approved commands."
              onClick={() => setPage("agent")} />
            <QuickCard icon={FolderOpen} title="Open a project" cta="Open workspace"
              description="Browse folders, inspect source files and open them in the editor."
              onClick={() => setPage("projects")} />
            <QuickCard icon={MessageSquare} title="Ask a question" cta="Start conversation"
              description="Brainstorm ideas, explain code or work through a technical problem."
              onClick={() => setPage("chat")} />
            <QuickCard icon={Terminal} title="Open terminal" cta="Open terminal"
              description="Run project scripts in CMD or PowerShell with approval prompts."
              onClick={() => setPage("terminal")} />
          </div>

          <SectionHeading
            className="lower-heading"
            eyebrow="Workspace"
            title={project ? "Current project" : "Your project"}
            right={<button type="button" className="text-action" onClick={chooseProject}>{project ? "Change project" : "Open project"} <ArrowUp size={13} aria-hidden="true" /></button>}
          />
          <div className="project-overview">
            <div className="project-overview-icon" aria-hidden="true"><FolderOpen size={22} /></div>
            <div className="project-overview-copy">
              <b>{project ? rootName : "No project open"}</b>
              <span>{project || "Open a local folder to let Syntaxa read and edit its files."}</span>
            </div>
            <div className="project-overview-meta">
              {project ? <><span className="status-dot healthy" aria-hidden="true" />{files.length} items indexed</> : "Local workspace"}
            </div>
            <IconButton icon={ChevronRight} label="Open project" className="subtle-icon-btn" onClick={chooseProject} />
          </div>

          <SectionHeading
            className="lower-heading"
            eyebrow="Activity"
            title="Latest agent activity"
            right={<button type="button" className="text-action" onClick={() => setPage("agent")}>Open agent <ChevronRight size={13} aria-hidden="true" /></button>}
          />
          <div className="activity-overview">
            {agentEvents.length ? (
              agentEvents.slice(-3).reverse().map((event, index) => (
                <div className="activity-overview-row" key={index}>
                  <span className={"activity-dot " + event.event} aria-hidden="true" />
                  <span>{event.label || event.message || event.event}</span>
                  <small>{formatTime(event.timestamp)}</small>
                </div>
              ))
            ) : (
              <div className="activity-empty"><Activity size={16} aria-hidden="true" /><span>Your agent activity will appear here when you start a task.</span></div>
            )}
          </div>
        </div>

        <aside className="dashboard-side">
          <section className="side-panel" aria-label="AI connections">
            <div className="side-panel-heading"><span className="eyebrow">AI connections</span><span className="side-live"><i aria-hidden="true" /> Local</span></div>
            <div className="provider-row">
              <div className="provider-avatar groq-avatar" aria-hidden="true">G</div>
              <div className="provider-row-copy"><b>Groq</b><span>Fast inference</span></div>
              <span className={"connection-state " + (settings.groqConfigured ? "online" : "offline")}>{settings.groqConfigured ? "Ready" : "Not set"}</span>
            </div>
            <div className="provider-row">
              <div className="provider-avatar gemini-avatar" aria-hidden="true">✦</div>
              <div className="provider-row-copy"><b>Google Gemini</b><span>Reasoning & vision</span></div>
              <span className={"connection-state " + (settings.geminiConfigured ? "online" : "offline")}>{settings.geminiConfigured ? "Ready" : "Not set"}</span>
            </div>
            <button type="button" className="panel-action" onClick={() => setPage("settings")}>Manage providers <ChevronRight size={14} aria-hidden="true" /></button>
          </section>

          <section className="side-panel project-side-panel" aria-label="Active model">
            <div className="side-panel-heading"><span className="eyebrow">Active model</span><Cpu size={15} aria-hidden="true" /></div>
            <div className="active-model-name">{settings.provider === "gemini" ? "Google Gemini" : "Groq"}</div>
            <div className="active-model-id">{settings.provider === "gemini" ? settings.geminiModel : settings.groqModel}</div>
            <button type="button" className="panel-action" onClick={() => setPage("models")}>Change model <ChevronRight size={14} aria-hidden="true" /></button>
          </section>

          <div className="privacy-panel">
            <Shield size={16} aria-hidden="true" />
            <div><b>Your code stays on your PC</b><span>Files are handled locally. API requests go directly to your selected AI provider.</span></div>
          </div>
        </aside>
      </div>
    </motion.div>
  );
}

function ChatPage({
  page, settings, setSettings, messages, busy, profile, input, setInput, send, newChat, setPage,
  rootName, pendingAttachments, attachFiles, removeAttachment,
  agentRunning, agentEvents, liveFile, liveContent, copiedIndex, copyMessage,
}) {
  const isAgent = page === "agent";
  const textareaRef = useRef(null);
  const messagesEndRef = useRef(null);

  useEffect(() => {
    const container = messagesEndRef.current?.parentElement;
    if (!container) return;
    container.scrollTo({
      top: container.scrollHeight,
      behavior: settings.animations ? "smooth" : "auto",
    });
  }, [messages.length, busy, agentEvents.length, settings.animations]);

  const handleKeyDown = (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      send(input, { agent: isAgent });
    }
  };

  return (
    <motion.div className={"page chat-page " + (isAgent ? "agent-page" : "")} {...pageMotion} transition={{ duration: settings.animations ? 0.18 : 0 }}>
      <div className="chat-heading">
        <div>
          <div className="eyebrow">{isAgent ? "Project-aware mode" : "Your AI workspace"}</div>
          <h1>{isAgent ? "Let's build it." : "What are we working on?"}</h1>
          <p>{isAgent ? "Syntaxa can inspect, edit and save your project as it works." : "Ask a question, explore an idea or solve a coding problem."}</p>
        </div>
        <div className="chat-controls">
          <div className="mode-toggle" role="group" aria-label="Assistant mode">
            <button type="button" className={!isAgent ? "active" : ""} onClick={() => setPage("chat")}>Chat</button>
            <button type="button" className={isAgent ? "active" : ""} onClick={() => setPage("agent")}>Code agent</button>
          </div>
          <label className="sr-only" htmlFor="provider-select">AI provider</label>
          <select id="provider-select" value={settings.provider} onChange={(e) => setSettings((s) => ({ ...s, provider: e.target.value }))}>
            <option value="groq">Groq</option>
            <option value="gemini">Gemini</option>
          </select>
          <IconButton icon={Plus} label="New conversation" onClick={newChat} />
        </div>
      </div>

      <div className="messages" role="log" aria-live="polite">
        {messages.length === 0 && (
          <div className="starter-grid">
            {STARTERS.map(([title, prompt]) => (
              <StarterCard key={title} title={title} prompt={prompt} onSelect={(p) => send(p, { agent: isAgent })} />
            ))}
          </div>
        )}
        {messages.map((m, i) => (
          <div className={"message-row " + m.role} key={i}>
            <div className="message-avatar" aria-hidden="true">{m.role === "assistant" ? <span>{"</>"}</span> : (profile.initials || "D")}</div>
            <div className="message-body">
              <div className="message-meta">
                {m.role === "assistant" ? "Syntaxa" : profile.name}
                <span>{formatTime(m.time)}</span>
              </div>
              <RichMessage content={m.content} />
              {Array.isArray(m.attachments) && m.attachments.length > 0 && (
                <div className="message-attachments">
                  {m.attachments.map((file, index) => (
                    <div className="message-attachment" key={file.name + index}>
                      {file.kind === "image" ? <ImageIcon size={14} /> : <FileText size={14} />}
                      <span>{file.name}</span>
                      <small>{formatBytes(file.size)}</small>
                    </div>
                  ))}
                </div>
              )}
            </div>
            <button type="button" className="copy-btn" onClick={() => copyMessage(m.content, i)} aria-label="Copy message">
              {copiedIndex === i ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
            </button>
          </div>
        ))}
        {busy && (
          <div className="message-row assistant" aria-live="polite">
            <div className="message-avatar" aria-hidden="true">{"</>"}</div>
            <div className="message-body">
              <div className="message-meta">Syntaxa <span>Working</span></div>
              <div className="thinking"><span /><span /><span /></div>
            </div>
          </div>
        )}
        <div ref={messagesEndRef} />
      </div>

      {isAgent && (
        <div className="agent-live-panel">
          <div className="agent-live-header">
            <div>
              <span className={"agent-live-pulse " + (agentRunning ? "active" : "")} aria-hidden="true" />
              <div className="agent-live-heading-copy">
                <b>Live workspace</b>
                <small>{agentRunning ? "Changes are saved as the agent works" : "Ready for a task · open a project to begin"}</small>
              </div>
            </div>
            <button type="button" className="agent-stop-btn" disabled={!agentRunning} onClick={() => window.syntaxa?.cancelAgent?.()}>
              <X size={14} aria-hidden="true" /> Stop agent
            </button>
          </div>
          <div className="agent-live-grid">
            <section className="agent-activity-pane">
              <div className="agent-pane-title"><span>Activity</span><small>{agentEvents.length} events</small></div>
              <div className="agent-event-list">
                {agentEvents.length ? (
                  agentEvents.slice(-8).reverse().map((event, index) => (
                    <div className="agent-event-row" key={index}>
                      <span className={"agent-event-icon " + event.event} aria-hidden="true">
                        {event.event === "file_changed" ? <Save size={13} /> :
                         event.event === "tool_started" ? <Wrench size={13} /> :
                         event.event === "task_finished" ? <Check size={13} /> :
                         event.event === "command_started" ? <Terminal size={13} /> : <Activity size={13} />}
                      </span>
                      <span className="agent-event-label">{event.label || event.message || event.event}</span>
                      <small>{new Date(event.timestamp || Date.now()).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })}</small>
                    </div>
                  ))
                ) : (
                  <div className="agent-event-empty">File reads, saves and test runs will appear here while Syntaxa works.</div>
                )}
              </div>
            </section>
            <section className="agent-preview-pane">
              <div className="agent-pane-title"><span>Live file preview</span><small>{liveFile || "Waiting for first edit"}</small></div>
              {liveFile ? (
                <Editor
                  height="238px"
                  theme="vs-dark"
                  language={languageForFile(liveFile)}
                  value={liveContent}
                  options={{ readOnly: true, minimap: { enabled: false }, wordWrap: "on", automaticLayout: true, scrollBeyondLastLine: false, padding: { top: 12 }, fontSize: 12, fontFamily: "Cascadia Code, Consolas, monospace", lineNumbers: "on" }}
                />
              ) : (
                <div className="agent-preview-empty">
                  <Code2 size={22} aria-hidden="true" />
                  <b>Your code changes will show here</b>
                  <span>When Syntaxa saves a file, its latest contents appear in this preview.</span>
                </div>
              )}
            </section>
          </div>
        </div>
      )}

      <div className="composer-wrap">
        {pendingAttachments.length > 0 && (
          <div className="pending-attachments" aria-label="Files ready to send">
            {pendingAttachments.map((file, index) => (
              <div className="pending-attachment" key={file.name + index}>
                {file.kind === "image" ? <ImageIcon size={15} /> : <FileText size={15} />}
                <span>{file.name}<small>{formatBytes(file.size)}</small></span>
                <button type="button" onClick={() => removeAttachment(index)} aria-label={"Remove " + file.name}><X size={13} /></button>
              </div>
            ))}
          </div>
        )}
        <div className="composer">
          <label className="sr-only" htmlFor="composer-input">Message Syntaxa</label>
          <textarea
            id="composer-input"
            ref={textareaRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={isAgent ? "Ask Syntaxa to inspect, edit or build something in your project..." : "Message Syntaxa..."}
            rows={2}
          />
          <div className="composer-bottom">
            <div className="composer-tools">
              <button type="button" className="attach-btn" onClick={attachFiles}><Paperclip size={15} aria-hidden="true" /> Add files</button>
              <div className="composer-hints">
                <span><kbd>Enter</kbd> to send</span>
                <span><kbd>Shift + Enter</kbd> for new line</span>
                {rootName && <span className="context-label"><Folder size={12} aria-hidden="true" />{rootName}</span>}
              </div>
            </div>
            <button type="button" className="send-btn" disabled={busy || (!input.trim() && pendingAttachments.length === 0)} onClick={() => send(input, { agent: isAgent })} aria-label="Send message">
              {busy ? <Loader2 className="spin" size={17} aria-hidden="true" /> : <Send size={17} aria-hidden="true" />}
            </button>
          </div>
        </div>
        <div className="disclaimer">Text and code files work with either provider. Images and PDFs require Gemini. Attach up to five files per message.</div>
      </div>
    </motion.div>
  );
}

function ProjectsPage({
  page, project, files, selectedFile, content, dirty, settings, chooseProject, openFile, saveFile,
  setContent, refresh, rootName, recentProjects, createProject, activateProject, renameProject,
  deleteProject, removeRecentProject,
}) {
  return (
    <motion.div className="page project-page" {...pageMotion}>
      <div className="page-title-row">
        <div>
          <div className="eyebrow">Local development</div>
          <h1>{page === "editor" ? "Code editor" : "Projects"}</h1>
          <p>{project || "Create a workspace or open a folder from your computer."}</p>
        </div>
        <div className="project-page-actions">
          <button type="button" className="secondary-btn" onClick={chooseProject}><FolderOpen size={15} aria-hidden="true" /> Open folder</button>
          <button type="button" className="primary-btn" onClick={createProject}><FolderPlus size={15} aria-hidden="true" /> New project</button>
        </div>
      </div>

      <section className="project-manager" aria-label="Project manager">
        <div className="project-manager-heading">
          <div><b>Recent workspaces</b><span>Switch between folders, rename them or remove them from this list.</span></div>
          <small>{recentProjects.length} saved</small>
        </div>
        {recentProjects.length > 0 ? (
          <div className="project-card-grid">
            {recentProjects.map((item) => (
              <article className={"project-card " + (item.path === project ? "current" : "")} key={item.path}>
                <button type="button" className="project-card-open" onClick={() => activateProject(item.path)} title={item.path}>
                  <span className="project-card-icon"><FolderOpen size={18} /></span>
                  <span className="project-card-copy"><b>{item.name || fileName(item.path)}</b><small>{item.path}</small></span>
                  {item.path === project && <span className="project-current-tag">Open</span>}
                </button>
                <div className="project-card-actions">
                  <button type="button" onClick={() => renameProject(item.path)}><Pencil size={13} /> Rename</button>
                  <button type="button" onClick={() => removeRecentProject(item.path)}><X size={13} /> Remove</button>
                  <button type="button" className="danger-action" onClick={() => deleteProject(item.path)}><Trash2 size={13} /> Recycle Bin</button>
                </div>
              </article>
            ))}
          </div>
        ) : (
          <div className="project-manager-empty">
            <FolderPlus size={22} />
            <span>Your recent projects will appear here.</span>
          </div>
        )}
      </section>

      {!project ? (
        <div className="empty-state">
          <FolderOpen size={32} aria-hidden="true" />
          <h3>No project opened</h3>
          <p>Open an existing folder or create a new project to browse and edit its files.</p>
          <div className="empty-state-actions">
            <button type="button" className="secondary-btn" onClick={chooseProject}>Open folder</button>
            <button type="button" className="primary-btn" onClick={createProject}>New project</button>
          </div>
        </div>
      ) : (
        <div className="workspace">
          <div className="file-panel">
            <div className="panel-title">
              <span>Explorer</span>
              <IconButton icon={Activity} label="Refresh file list" onClick={() => refresh()} size={14} />
            </div>
            <div className="root-name"><FolderOpen size={14} aria-hidden="true" />{rootName}</div>
            <div className="file-list" role="tree" aria-label="Project files">
              {files.map((f) => (
                <button
                  key={f.path}
                  type="button"
                  className={"file-item " + (selectedFile === f.path ? "selected" : "")}
                  style={{ paddingLeft: 12 + (f.path.split("/").length - 1) * 13 }}
                  onClick={() => !f.directory && openFile(f.path)}
                  role="treeitem"
                  aria-selected={selectedFile === f.path}
                >
                  {f.directory ? <Folder size={14} aria-hidden="true" /> : <FileCode2 size={14} aria-hidden="true" />}
                  <span>{fileName(f.path)}</span>
                </button>
              ))}
              {files.length === 0 && <div className="file-list-empty">This folder is empty, or there are no supported files to show yet.</div>}
            </div>
          </div>
          <div className="editor-panel">
            {selectedFile ? (
              <>
                <div className="editor-toolbar">
                  <div><FileCode2 size={14} aria-hidden="true" />{selectedFile}{dirty && <span className="dirty-dot" aria-label="Unsaved changes" />}</div>
                  <button type="button" className="save-btn" onClick={saveFile} disabled={!dirty}><Save size={14} aria-hidden="true" /> Save</button>
                </div>
                <Editor
                  height="100%"
                  theme="vs-dark"
                  language={languageForFile(selectedFile)}
                  value={content}
                  onChange={(v) => setContent(v || "")}
                  options={{ fontSize: settings.fontSize || 14, minimap: { enabled: false }, wordWrap: "on", automaticLayout: true, scrollBeyondLastLine: false, padding: { top: 16 }, fontFamily: "Cascadia Code, Consolas, monospace" }}
                />
              </>
            ) : (
              <div className="empty-editor">
                <Code2 size={25} aria-hidden="true" />
                <b>Select a file to edit</b>
                <span>Choose a file from the explorer.</span>
              </div>
            )}
          </div>
        </div>
      )}
    </motion.div>
  );
}
function TerminalPage({ project, shell, setShell, terminalText, setTerminalText, command, setCommand, runCommand }) {
  return (
    <motion.div className="page terminal-page" {...pageMotion}>
      <div className="page-title-row">
        <div>
          <div className="eyebrow">Command line</div>
          <h1>Terminal</h1>
          <p>{project || "Open a project first to select its working directory."}</p>
        </div>
        <label className="sr-only" htmlFor="shell-select">Shell</label>
        <select id="shell-select" className="terminal-select" value={shell} onChange={(e) => setShell(e.target.value)}>
          <option value="cmd">Command Prompt</option>
          <option value="powershell">PowerShell</option>
        </select>
      </div>

      <div className="terminal-window">
        <div className="terminal-bar">
          <div><i /><i /><i /><span>{shell === "cmd" ? "cmd.exe" : "PowerShell"}</span></div>
          <IconButton icon={Trash2} label="Clear terminal" onClick={() => setTerminalText("")} size={14} />
        </div>
        <pre className="terminal-output" aria-live="polite">{terminalText}</pre>
        <div className="terminal-input-row">
          <span aria-hidden="true">{shell === "cmd" ? ">" : "PS >"}</span>
          <label className="sr-only" htmlFor="terminal-input">Command</label>
          <input
            id="terminal-input"
            value={command}
            onChange={(e) => setCommand(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && runCommand()}
            placeholder="Enter a command..."
          />
          <IconButton icon={ArrowUp} label="Run command" className="send-btn" onClick={runCommand} size={16} />
        </div>
      </div>
      <div className="bottom-note"><Shield size={15} aria-hidden="true" /> Commands run only after you confirm them. Be careful with commands that modify or delete files.</div>
    </motion.div>
  );
}

function SettingsPage({ settings, setSettings, keys, setKeys, saveSettings }) {
  const [saved, setSaved] = useState(false);
  const handleSave = async () => {
    await saveSettings();
    setSaved(true);
    setTimeout(() => setSaved(false), 1600);
  };
  return (
    <motion.div className="page settings-page" {...pageMotion}>
      <div className="page-title-row">
        <div><div className="eyebrow">Preferences</div><h1>Settings</h1><p>Configure your Syntaxa workspace.</p></div>
        <button type="button" className="primary-btn" onClick={handleSave}>
          {saved ? <Check size={15} aria-hidden="true" /> : <Save size={15} aria-hidden="true" />} {saved ? "Saved" : "Save settings"}
        </button>
      </div>

      <section className="settings-card">
        <div className="settings-section-title">
          <div className="settings-icon"><Cpu size={17} aria-hidden="true" /></div>
          <div><h3>AI providers</h3><p>Connect your Groq and Gemini API keys.</p></div>
        </div>
        <label className="field-label">Default provider
          <select value={settings.provider} onChange={(e) => setSettings((s) => ({ ...s, provider: e.target.value }))}>
            <option value="groq">Groq</option>
            <option value="gemini">Google Gemini</option>
          </select>
        </label>
        <div className="settings-two">
          <label className="field-label">Groq model ID
            <input value={settings.groqModel} onChange={(e) => setSettings((s) => ({ ...s, groqModel: e.target.value }))} />
          </label>
          <label className="field-label">Gemini model ID
            <input value={settings.geminiModel} onChange={(e) => setSettings((s) => ({ ...s, geminiModel: e.target.value }))} />
          </label>
        </div>
        <div className="settings-two">
          <label className="field-label">Groq API key <span className="key-status">{settings.groqConfigured ? (settings.groqKeySource === "environment" ? "● From environment" : "● Saved on this PC") : "○ Not configured"}</span>
            <input type="password" autoComplete="off" value={keys.groq} onChange={(e) => setKeys((s) => ({ ...s, groq: e.target.value }))} placeholder="Paste a Groq API key" />
          </label>
          <label className="field-label">Gemini API key <span className="key-status">{settings.geminiConfigured ? (settings.geminiKeySource === "environment" ? "● From environment" : "● Saved on this PC") : "○ Not configured"}</span>
            <input type="password" autoComplete="off" value={keys.gemini} onChange={(e) => setKeys((s) => ({ ...s, gemini: e.target.value }))} placeholder="Paste a Gemini API key" />
          </label>
        </div>
        <div className="inline-note"><Shield size={14} aria-hidden="true" /> Keys entered here are encrypted with Windows secure storage. You can also use Windows environment variables GROQ_API_KEY and GEMINI_API_KEY for local development.</div>
        <div className="secret-explainer">GitHub Actions secrets are only available inside GitHub workflows. They are not sent to installed copies of Syntaxa and must never be embedded in a public installer. For the downloaded app, paste your own keys above; they stay encrypted on this PC.</div>
      </section>

      <section className="settings-card">
        <div className="settings-section-title">
          <div className="settings-icon"><Monitor size={17} aria-hidden="true" /></div>
          <div><h3>Appearance</h3><p>Personalize your editor environment.</p></div>
        </div>
        <div className="settings-two">
          <label className="field-label">Theme
            <select value={settings.theme} onChange={(e) => setSettings((s) => ({ ...s, theme: e.target.value }))}>
              <option value="dark">Dark</option>
              <option value="light">Light</option>
            </select>
          </label>
          <label className="field-label">Editor font size
            <input
              type="number" min="10" max="24" value={settings.fontSize}
              onChange={(e) => setSettings((s) => ({ ...s, fontSize: clamp(Number(e.target.value) || 14, 10, 24) }))}
            />
          </label>
        </div>
        <label className="toggle-row">
          <span><b>Interface animations</b><small>Use subtle page and panel transitions.</small></span>
          <input type="checkbox" checked={settings.animations} onChange={(e) => setSettings((s) => ({ ...s, animations: e.target.checked }))} />
        </label>
      </section>
      <div className="settings-foot">Provider rate limits and API costs are controlled by Groq and Google, not Syntaxa.</div>
    </motion.div>
  );
}

function AccountPage({ profile, setProfile }) {
  return (
    <motion.div className="page settings-page" {...pageMotion}>
      <div className="page-title-row">
        <div><div className="eyebrow">Local profile</div><h1>Account</h1><p>A profile stored on this device.</p></div>
      </div>
      <section className="settings-card account-card">
        <Avatar initials={profile.initials} size="large" />
        <label className="field-label">Display name
          <input
            value={profile.name}
            onChange={(e) => setProfile((s) => ({ ...s, name: e.target.value, initials: (e.target.value.trim()[0] || "D").toUpperCase() }))}
          />
        </label>
        <div className="inline-note"><Shield size={14} aria-hidden="true" /> This is a local profile, not online authentication.</div>
      </section>
    </motion.div>
  );
}

function ModelsPage({ settings, setSettings, setPage }) {
  const models = [
    { id: "groq", name: "Groq", icon: Zap, description: "Fast inference for coding and chat.", model: settings.groqModel, ready: settings.groqConfigured },
    { id: "gemini", name: "Google Gemini", icon: Sparkles, description: "Vision analysis and general reasoning.", model: settings.geminiModel, ready: settings.geminiConfigured },
  ];
  return (
    <motion.div className="page settings-page" {...pageMotion}>
      <div className="page-title-row">
        <div><div className="eyebrow">Model routing</div><h1>AI models</h1><p>Choose which provider powers your conversations.</p></div>
        <button type="button" className="primary-btn" onClick={() => setPage("settings")}><Settings size={15} aria-hidden="true" /> Configure providers</button>
      </div>
      <div className="model-grid">
        {models.map((m) => (
          <div className={"model-card " + (settings.provider === m.id ? "chosen" : "")} key={m.id}>
            <div className="model-logo" aria-hidden="true"><m.icon size={21} /></div>
            <div className="model-name">{m.name}</div>
            <p>{m.description}</p>
            <code>{m.model}</code>
            <span className={"model-status " + (m.ready ? "ok" : "")}>{m.ready ? "API key configured" : "API key needed"}</span>
            <button type="button" className="secondary-btn" onClick={() => setSettings((s) => ({ ...s, provider: m.id }))}>
              {settings.provider === m.id ? "Selected" : "Use provider"}
            </button>
          </div>
        ))}
      </div>
    </motion.div>
  );
}

function HistoryPage({ conversations, newChat, restoreConversation, clearHistory, renameConversation, deleteConversation }) {
  return (
    <motion.div className="page settings-page" {...pageMotion}>
      <div className="page-title-row">
        <div>
          <div className="eyebrow">Saved locally on this PC</div>
          <h1>Conversation history</h1>
          <p>Pick up an earlier chat or start something fresh.</p>
        </div>
        <div className="history-actions">
          <button type="button" className="secondary-btn" onClick={() => {
            if (window.confirm("Clear all saved conversations and the current chat?")) clearHistory();
          }}>
            <Trash2 size={15} aria-hidden="true" /> Clear history
          </button>
          <button type="button" className="primary-btn" onClick={newChat}>
            <Plus size={15} aria-hidden="true" /> New chat
          </button>
        </div>
      </div>
      <div className="history-list">
        {conversations.map((conversation) => (
          <div className="history-item" key={conversation.id}>
            <button type="button" className="history-item-open" onClick={() => restoreConversation(conversation)}>
              <MessageSquare size={17} aria-hidden="true" />
              <span className="history-item-copy">
                <b>{conversation.title || "Untitled conversation"}</b>
                <small>{(conversation.messages || []).length} messages · {new Date(conversation.updatedAt || Date.now()).toLocaleString()}</small>
              </span>
              <ChevronRight size={16} aria-hidden="true" />
            </button>
            <div className="history-row-actions">
              <button type="button" onClick={() => renameConversation(conversation)} aria-label="Rename conversation" title="Rename"><Pencil size={14} /></button>
              <button type="button" onClick={() => deleteConversation(conversation)} aria-label="Delete conversation" title="Delete"><Trash2 size={14} /></button>
            </div>
          </div>
        ))}
        {conversations.length === 0 && (
          <div className="empty-state">
            <History size={28} aria-hidden="true" />
            <h3>No saved conversations yet</h3>
            <p>When you start a new chat, your previous conversation will be saved here.</p>
          </div>
        )}
      </div>
    </motion.div>
  );
}
