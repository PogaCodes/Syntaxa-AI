import React, { useEffect, useMemo, useRef, useState } from "react";
import Editor from "@monaco-editor/react";
import { AnimatePresence, motion } from "framer-motion";
import { Activity, ArrowUp, Bot, Check, ChevronRight, CircleHelp, Clock3, Code2, Copy, Cpu, FileCode2, Folder, FolderOpen, History, LayoutDashboard, Loader2, MessageSquare, Monitor, PanelLeftClose, Plus, RefreshCw, Save, ScanEye, Search, Send, Settings, Shield, Sparkles, Terminal, Trash2, Wrench, X, Zap } from "lucide-react";

const nav = [["home","Home",LayoutDashboard],["chat","AI Chat",MessageSquare],["projects","Projects",FolderOpen],["agent","Agent",Bot],["editor","Code Editor",Code2],["terminal","Terminal",Terminal],["history","History",History],["models","Models",Cpu],["updates","AI Updates",Activity]];
const normalSystem = "You are Syntaxa, a helpful senior software engineering assistant. Give accurate, actionable answers and complete code when requested. Be honest about limitations. Never claim to have edited local files unless the app actually applied the edits.";
const agentSystem = "You are Syntaxa Agent. Use the user's project tree and selected-file context. Explain your plan briefly, then include one JSON code block with this exact shape if file changes are needed: {\"summary\":\"short summary\",\"files\":[{\"path\":\"relative/file/path\",\"content\":\"complete file content\"}]}. Only include files to create or replace. Never delete files, use absolute paths, or use .. path segments. If clarification is needed, ask instead. Do not claim files have been changed.";
function localValue(key, fallback) { try { const v = localStorage.getItem(key); return v ? JSON.parse(v) : fallback; } catch { return fallback; } }
function lang(file) { const ext=(file||"").split(".").pop().toLowerCase(); return ({js:"javascript",jsx:"javascript",ts:"typescript",tsx:"typescript",html:"html",css:"css",json:"json",py:"python",md:"markdown",yml:"yaml",yaml:"yaml",java:"java",cs:"csharp",cpp:"cpp",c:"c",go:"go",rs:"rust",sh:"shell",ps1:"powershell",xml:"xml"})[ext]||"plaintext"; }
function parseAgent(text) {
  const match = text.match(new RegExp("\\x60{3}(?:json)?\\s*([\\s\\S]*?)\\x60{3}", "i"));
  if (!match) return null;
  try {
    const data=JSON.parse(match[1].trim());
    if (!Array.isArray(data.files)) return null;
    const valid=data.files.every(f=>f && typeof f.path==="string" && typeof f.content==="string" && !f.path.startsWith("/") && !f.path.includes("..") && !/^[a-z]:/i.test(f.path));
    return valid ? data : null;
  } catch { return null; }
}

export default function App() {
  const [page,setPage]=useState("home");
  const [settings,setSettings]=useState({provider:"groq",groqModel:"openai/gpt-oss-120b",geminiModel:"gemini-3.8-flash",openrouterModel:"",autoModelUpdates:true,theme:"dark",animations:true,fontSize:14,groqConfigured:false,geminiConfigured:false,openrouterConfigured:false});
  const [keys,setKeys]=useState({groq:"",gemini:"",openrouter:"",deepseek:"",mistral:"",cohere:"",cloudflare:"",nvidia:""});
  const [modelCatalog,setModelCatalog]=useState({models:[],providers:[],updates:[],lastCheckedAt:null,nextCheckAt:null,autoUpdateEnabled:true});
  const [catalogBusy,setCatalogBusy]=useState(false);
  const [modelQuery,setModelQuery]=useState("");
  const [modelFilter,setModelFilter]=useState("all");
  const [project,setProject]=useState(localValue("syntaxa.project",""));
  const [files,setFiles]=useState([]);
  const [selectedFile,setSelectedFile]=useState("");
  const [content,setContent]=useState("");
  const [savedContent,setSavedContent]=useState("");
  const [messages,setMessages]=useState(localValue("syntaxa.messages",[]));
  const [input,setInput]=useState("");
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [shell,setShell]=useState("cmd");
  const [command,setCommand]=useState("");
  const [terminalText,setTerminalText]=useState("Syntaxa Terminal\nOpen a project folder to begin.\n");
  const [profile,setProfile]=useState(localValue("syntaxa.profile",{name:"Developer",initials:"D"}));
  const [version,setVersion]=useState("0.1.0");
  const [collapsed,setCollapsed]=useState(false);
  const [prepared,setPrepared]=useState(null);
  const [copied,setCopied]=useState(-1);
  const [agentEvents,setAgentEvents]=useState([]);
  const [agentRunning,setAgentRunning]=useState(false);
  const [liveFile,setLiveFile]=useState("");
  const [liveContent,setLiveContent]=useState("");
  const projectRef=useRef(project);
  const selectedFileRef=useRef(selectedFile);
  projectRef.current=project;
  selectedFileRef.current=selectedFile;

  useEffect(()=>{
    if(window.syntaxa){
      window.syntaxa.getSettings().then(setSettings).catch(e=>setError(e.message));
      window.syntaxa.getVersion().then(setVersion);
      window.syntaxa.getModelCatalog().then(setModelCatalog).catch(()=>{});
    }
    if(project) refresh(project);
  },[]);
  useEffect(()=>localStorage.setItem("syntaxa.project",JSON.stringify(project)),[project]);
  useEffect(()=>localStorage.setItem("syntaxa.messages",JSON.stringify(messages.slice(-120))),[messages]);
  useEffect(()=>localStorage.setItem("syntaxa.profile",JSON.stringify(profile)),[profile]);
  useEffect(()=>{document.documentElement.dataset.theme=settings.theme||"dark";},[settings.theme]);
  useEffect(()=>{
    if(!window.syntaxa?.onModelCatalogUpdate)return;
    return window.syntaxa.onModelCatalogUpdate(setModelCatalog);
  },[]);
  useEffect(()=>{
    if(!window.syntaxa?.onAgentEvent)return;
    return window.syntaxa.onAgentEvent(async event=>{
      setAgentEvents(previous=>previous.concat([event]).slice(-40));
      if(event.event==="file_changed"){
        const root=projectRef.current;
        if(root){
          try{
            const latest=await window.syntaxa.readFile(root,event.path);
            setLiveFile(event.path);
            setLiveContent(latest);
            setFiles(await window.syntaxa.listFiles(root));
            if(selectedFileRef.current===event.path){
              setContent(latest);
              setSavedContent(latest);
            }
          }catch(error){setError(error.message);}
        }
      }
      if(event.event==="task_finished"||event.event==="task_error")setAgentRunning(false);
    });
  },[]);


  async function refresh(root=project){if(!root||!window.syntaxa)return;try{setFiles(await window.syntaxa.listFiles(root));}catch(e){setError(e.message);}}
  async function chooseProject(){
    try{const root=await window.syntaxa.openProject();if(!root)return;setProject(root);setFiles([]);setSelectedFile("");setContent("");setSavedContent("");await refresh(root);setPage("projects");setError("");}
    catch(e){setError(e.message);}
  }
  async function openFile(file){
    try{const text=await window.syntaxa.readFile(project,file);setSelectedFile(file);setContent(text);setSavedContent(text);setPage("editor");setError("");}
    catch(e){setError(e.message);}
  }
  async function saveFile(){
    try{await window.syntaxa.writeFile(project,selectedFile,content);setSavedContent(content);await refresh();setError("");}
    catch(e){setError(e.message);}
  }
  async function send(text=input,options={}){
    const prompt=text.trim();
    if(!prompt||busy)return;
    if(!window.syntaxa){setError("Launch Syntaxa as a desktop app to use local tools.");return;}
    const codingAction=/\b(edit|modify|change|update|create|add|implement|fix|refactor|rewrite|remove|delete|write|build)\b/i.test(prompt);
    const projectTarget=/\b(file|files|folder|project|repository|repo|code|component|function|bug|feature|app|website|script|source|program)\b/i.test(prompt);
    const agent=Boolean(options.agent)||(codingAction&&projectTarget);
    if(agent&&page!=="agent")setPage("agent");
    const next=messages.concat([{role:"user",content:prompt,time:Date.now()}]);
    setMessages(next);setInput("");setBusy(true);setError("");setPrepared(null);
    const provider=options.provider||settings.provider;
    const model=provider==="gemini"?settings.geminiModel:provider==="openrouter"?settings.openrouterModel:settings.groqModel;
    try{
      if(agent){
        if(!project){
          setMessages(old=>old.concat([{role:"assistant",content:"Open a project folder first so I can inspect and edit real files. You can still ask me general coding questions in AI Chat.",time:Date.now()}]));
          return;
        }
        if(dirty && selectedFile){
          const shouldSave=window.confirm("The selected editor file has unsaved changes. Save them before the agent starts?");
          if(!shouldSave) throw new Error("Agent task cancelled so your unsaved editor changes are not overwritten.");
          await saveFile();
        }
        setAgentEvents([]);
        setLiveFile("");
        setLiveContent("");
        setAgentRunning(true);
        const answer=await window.syntaxa.runAgent({
          provider,model,project,
          selectedFile:selectedFile||"",
          selectedContent:selectedFile?content:"",
          messages:next.slice(-24).map(m=>({role:m.role,content:m.content}))
        });
        setMessages(old=>old.concat([{role:"assistant",content:answer,time:Date.now()}]));
        await refresh(project);
      }else{
        const tree=files.map(f=>(f.directory?"[folder] ":"[file] ")+f.path).join("\n");
        const context=project?"\n\nOpened project: "+project+"\nProject tree:\n"+tree+(selectedFile?"\n\nSelected file: "+selectedFile+"\nCurrent contents:\n"+content.slice(0,16000):""):"";
        const history=[{role:"system",content:normalSystem+context}].concat(next.slice(-24).map(m=>({role:m.role,content:m.content})));
        const answer=await window.syntaxa.chat({provider,model,messages:history,imageBase64:options.imageBase64});
        setMessages(old=>old.concat([{role:"assistant",content:answer,time:Date.now()}]));
      }
    }catch(error){
      setMessages(old=>old.concat([{role:"assistant",content:"I couldn't complete that request: "+error.message,time:Date.now()}]));
      setError(error.message);
    }finally{
      setBusy(false);
      setAgentRunning(false);
    }
  }
  async function vision(){
    if(!window.confirm("Capture your current screen and send it to Gemini for analysis?"))return;
    try{const imageBase64=await window.syntaxa.captureScreen();setPage("chat");await send("Inspect this screenshot. Explain visible UI problems and recommend specific fixes.",{provider:"gemini",imageBase64});}
    catch(e){setError(e.message);}
  }
  async function applyChanges(){
    if(!prepared||!project)return;
    if(!window.confirm("Apply "+prepared.files.length+" prepared file change(s) to "+project+"? Existing matching files will be replaced."))return;
    try{for(const f of prepared.files)await window.syntaxa.writeFile(project,f.path,f.content);await refresh();setPrepared(null);setPage("projects");setError("");}
    catch(e){setError(e.message);}
  }
  async function runCommand(){
    if(!project){setError("Open a project folder before using the terminal.");return;}
    if(!command.trim())return;
    if(!window.confirm("Run this command in the opened project?\\n\\n"+command))return;
    const current=command;setCommand("");setTerminalText(v=>v+"\n> "+current+"\n");
    try{const result=await window.syntaxa.runCommand(project,shell,current);setTerminalText(v=>v+result.output+"\n[exit code: "+result.exitCode+"]\n");}
    catch(e){setTerminalText(v=>v+e.message+"\\n");}
  }
  async function saveSettings(){
    try{
      await window.syntaxa.saveSettings(settings);
      for(const [provider,key] of Object.entries(keys)){if(key.trim())await window.syntaxa.saveApiKey(provider,key);}
      setKeys({groq:"",gemini:"",openrouter:"",deepseek:"",mistral:"",cohere:"",cloudflare:"",nvidia:""});
      setSettings(await window.syntaxa.getSettings());
      setModelCatalog(await window.syntaxa.getModelCatalog());
      setError("");alert("Settings saved.");
    }catch(e){setError(e.message);}
  }
  async function checkModelUpdates(){
    if(!window.syntaxa)return;
    setCatalogBusy(true);setError("");
    try{setModelCatalog(await window.syntaxa.syncModelCatalog());}
    catch(e){setError("Model update failed: "+e.message);}
    finally{setCatalogBusy(false);}
  }
  async function setAutomaticUpdates(enabled){
    try{
      await window.syntaxa.saveSettings({autoModelUpdates:enabled});
      setSettings(current=>({...current,autoModelUpdates:enabled}));
      setModelCatalog(await window.syntaxa.getModelCatalog());
      if(enabled)await checkModelUpdates();
    }catch(e){setError(e.message);}
  }
  async function useCatalogModel(model){
    let updates;
    if(model.providerId==="openrouter")updates={provider:"openrouter",openrouterModel:model.id};
    else if(model.providerId==="groq")updates={provider:"groq",groqModel:model.id};
    else if(model.providerId==="gemini")updates={provider:"gemini",geminiModel:model.id.replace(/^models\\//,"")};
    else {setError("This provider is currently catalog-only in Syntaxa. Select its model through OpenRouter when available.");return;}
    setSettings(current=>({...current,...updates}));
    try{await window.syntaxa.saveSettings(updates);setPage("chat");setError("");}
    catch(e){setError(e.message);}
  }
  function newChat(){setMessages([]);setPrepared(null);setPage("chat");setError("");}
  const dirty=content!==savedContent;
  const ready=settings.provider==="gemini"?settings.geminiConfigured:settings.provider==="openrouter"?settings.openrouterConfigured:settings.groqConfigured;
  const providerLabel=settings.provider==="gemini"?"Google Gemini":settings.provider==="openrouter"?"OpenRouter":"Groq";
  const filteredCatalogModels=(modelCatalog.models||[]).filter(model=>{
    const query=modelQuery.trim().toLowerCase();
    const matchesQuery=!query||[model.name,model.id,model.providerName,model.publisher].some(value=>String(value||"").toLowerCase().includes(query));
    const matchesFilter=modelFilter==="all"||(modelFilter==="free"&&model.pricingStatus==="free")||(modelFilter==="paid"&&model.pricingStatus==="paid")||(modelFilter==="unknown"&&model.pricingStatus==="unknown");
    return matchesQuery&&matchesFilter;
  }).slice(0,100);
  const currentNav=nav.find(n=>n[0]===page);
  const rootName=project?project.split(/[\\\\/]/).pop():"";

  return <div className="app-shell">
    <aside className={"sidebar "+(collapsed?"collapsed":"")}>
      <div className="brand-row"><div className="brand-mark">&lt;/&gt;</div>{!collapsed&&<div className="brand-copy"><b>SYNTAXA</b><span>AI DEVELOPER</span></div>}<button className="icon-btn collapse-btn" onClick={()=>setCollapsed(v=>!v)} title="Collapse sidebar"><PanelLeftClose size={16}/></button></div>
      <button className="new-chat" onClick={newChat}><Plus size={16}/>{!collapsed&&"New conversation"}</button>
      {!collapsed&&<div className="nav-label">WORKSPACE</div>}
      <nav className="nav-list">{nav.map(item=>{const Icon=item[2];return <button key={item[0]} className={"nav-item "+(page===item[0]?"active":"")} onClick={()=>setPage(item[0])} title={item[1]}><Icon size={17}/>{!collapsed&&<span>{item[1]}</span>}{!collapsed&&item[0]==="agent"&&<span className="nav-tag">LIVE</span>}</button>;})}</nav>
      <div className="sidebar-bottom">
        <button className={"nav-item "+(page==="settings"?"active":"")} onClick={()=>setPage("settings")}><Settings size={17}/>{!collapsed&&"Settings"}</button>
        <button className={"nav-item "+(page==="account"?"active":"")} onClick={()=>setPage("account")}><div className="avatar small">{profile.initials||"D"}</div>{!collapsed&&"Account"}</button>
        {!collapsed&&<div className="sidebar-status"><span className="status-dot"></span> Local workspace <span className="version">v{version}</span></div>}
      </div>
    </aside>
    <main className="main-area">
      <header className="topbar">
        <div className="breadcrumbs"><span>Syntaxa</span><ChevronRight size={14}/><b>{currentNav?currentNav[1]:page}</b>{rootName&&<><ChevronRight size={14}/><span>{rootName}</span></>}</div>
        <div className="top-actions"><div className={"provider-pill "+(ready?"connected":"")}><span className="status-dot"></span>{providerLabel}</div><button className="icon-btn" title="Analyze screen with Gemini" onClick={vision}><ScanEye size={17}/></button><button className="open-project-btn" onClick={chooseProject}><FolderOpen size={15}/> Open project</button></div>
      </header>
      <div className="content">
        {error&&<div className="error-banner"><CircleHelp size={16}/><span>{error}</span><button onClick={()=>setError("")}><X size={15}/></button></div>}
        <AnimatePresence mode="wait">
          {page==="home"&&<motion.div key="home" className="page home-page" initial={{opacity:0,y:8}} animate={{opacity:1,y:0}} exit={{opacity:0,y:-5}} transition={{duration:settings.animations ? 0.18 : 0}}>
            <section className="home-hero">
              <div className="home-hero-copy">
                <div className="eyebrow"><span className="eyebrow-line"></span> SYNTAXA DEVELOPMENT STUDIO</div>
                <h1>Good to see you, <span>{(profile.name||"Developer").split(" ")[0]}.</span></h1>
                <p>Your workspace is ready. What are we building today?</p>
                <div className="hero-actions"><button className="primary-btn" onClick={()=>setPage("agent")}><Bot size={16}/> Start coding task</button><button className="secondary-btn" onClick={()=>setPage("chat")}><MessageSquare size={16}/> Ask Syntaxa</button></div>
              </div>
              <div className="home-hero-mark"><div className="home-mark-symbol">&lt;/&gt;</div><div className="home-mark-word">SYNTAXA <span>AI</span></div><small>BUILD • DEBUG • CREATE</small></div>
            </section>
            <div className="dashboard-layout">
              <div className="dashboard-main">
                <div className="section-heading dashboard-section-heading"><div><span className="eyebrow">GET STARTED</span><h2>Choose your next move</h2></div><span className="muted small-text">Your tools, one place</span></div>
                <div className="quick-grid">
                  <button className="quick-card quick-card-featured" onClick={()=>setPage("agent")}><div className="quick-card-top"><div className="quick-icon"><Bot size={20}/></div><span className="quick-kicker">MOST POWERFUL</span></div><h3>Code with Agent</h3><p>Let Syntaxa inspect your project, edit files live and run approved commands.</p><span className="quick-link">Start an agent task <ChevronRight size={15}/></span></button>
                  <button className="quick-card" onClick={()=>setPage("projects")}><div className="quick-icon"><FolderOpen size={20}/></div><h3>Open a project</h3><p>Browse folders, inspect source files and open them in the editor.</p><span className="quick-link">Open workspace <ChevronRight size={15}/></span></button>
                  <button className="quick-card" onClick={()=>setPage("chat")}><div className="quick-icon"><MessageSquare size={20}/></div><h3>Ask a question</h3><p>Brainstorm ideas, explain code or work through a technical problem.</p><span className="quick-link">Start conversation <ChevronRight size={15}/></span></button>
                  <button className="quick-card" onClick={()=>setPage("terminal")}><div className="quick-icon"><Terminal size={20}/></div><h3>Open terminal</h3><p>Run project scripts in CMD or PowerShell with approval prompts.</p><span className="quick-link">Open terminal <ChevronRight size={15}/></span></button>
                </div>
                <div className="section-heading dashboard-section-heading lower-heading"><div><span className="eyebrow">WORKSPACE</span><h2>{project?"Current project":"Your project"}</h2></div><button className="text-action" onClick={chooseProject}>{project?"Change project":"Open project"} <ArrowUp size={13}/></button></div>
                <div className="project-overview">
                  <div className="project-overview-icon"><FolderOpen size={22}/></div>
                  <div className="project-overview-copy"><b>{project?rootName:"No project open"}</b><span>{project?project:"Open a local folder to let Syntaxa read and edit its files."}</span></div>
                  <div className="project-overview-meta">{project?<><span className="status-dot healthy"></span>{files.length} items indexed</>:"LOCAL WORKSPACE"}</div>
                  <button className="subtle-icon-btn" onClick={chooseProject}><ChevronRight size={17}/></button>
                </div>
                <div className="section-heading dashboard-section-heading lower-heading"><div><span className="eyebrow">ACTIVITY</span><h2>Latest agent activity</h2></div><button className="text-action" onClick={()=>setPage("agent")}>Open agent <ChevronRight size={13}/></button></div>
                <div className="activity-overview">
                  {agentEvents.length?agentEvents.slice(-3).reverse().map((event,index)=><div className="activity-overview-row" key={index}><span className={"activity-dot "+event.event}></span><span>{event.label||event.message||event.event}</span><small>{new Date(event.timestamp||Date.now()).toLocaleTimeString([],{hour:"2-digit",minute:"2-digit"})}</small></div>):<div className="activity-empty"><Activity size={16}/><span>Your agent activity will appear here when you start a task.</span></div>}
                </div>
              </div>
              <aside className="dashboard-side">
                <section className="side-panel">
                  <div className="side-panel-heading"><span className="eyebrow">AI CONNECTIONS</span><span className="side-live"><i></i> LOCAL</span></div>
                  <div className="provider-row"><div className="provider-avatar groq-avatar">G</div><div className="provider-row-copy"><b>Groq</b><span>Fast inference</span></div><span className={"connection-state "+(settings.groqConfigured?"online":"offline")}>{settings.groqConfigured?"Ready":"Not set"}</span></div>
                  <div className="provider-row"><div className="provider-avatar gemini-avatar">✦</div><div className="provider-row-copy"><b>Google Gemini</b><span>Reasoning & vision</span></div><span className={"connection-state "+(settings.geminiConfigured?"online":"offline")}>{settings.geminiConfigured?"Ready":"Not set"}</span></div>
                  <button className="panel-action" onClick={()=>setPage("settings")}>Manage providers <ChevronRight size={14}/></button>
                </section>
                <section className="side-panel project-side-panel">
                  <div className="side-panel-heading"><span className="eyebrow">ACTIVE MODEL</span><Cpu size={15}/></div>
                  <div className="active-model-name">{settings.provider==="gemini"?"Google Gemini":"Groq"}</div>
                  <div className="active-model-id">{settings.provider==="gemini"?settings.geminiModel:settings.groqModel}</div>
                  <button className="panel-action" onClick={()=>setPage("models")}>Change model <ChevronRight size={14}/></button>
                </section>
                <div className="privacy-panel"><Shield size={16}/><div><b>Your code stays on your PC</b><span>Files are handled locally. API requests go directly to your selected AI provider.</span></div></div>
              </aside>
            </div>
          </motion.div>}

          {(page==="chat"||page==="agent")&&<motion.div key="chat" className={"page chat-page "+(page==="agent"?"agent-page":"")} initial={{opacity:0,y:8}} animate={{opacity:1,y:0}} exit={{opacity:0,y:-5}} transition={{duration:settings.animations ? 0.18 : 0}}>
            <div className="chat-heading"><div><div className="eyebrow">{page==="agent"?"PROJECT-AWARE MODE":"YOUR AI WORKSPACE"}</div><h1>{page==="agent"?"Let's build it.":"What are we working on?"}</h1><p>{page==="agent"?"Syntaxa can inspect, edit and save your project as it works.":"Ask a question, explore an idea or solve a coding problem."}</p></div><div className="chat-controls"><select value={settings.provider} onChange={e=>setSettings(s=>({...s,provider:e.target.value}))}><option value="groq">Groq</option><option value="gemini">Gemini</option><option value="openrouter">OpenRouter</option></select><button className="icon-btn" onClick={newChat}><Plus size={17}/></button></div></div>
            <div className="messages">
              {messages.length===0&&<div className="starter-grid">{[["Build a feature","Help me plan and implement a feature in my project."],["Debug an error","Help me understand and fix this error."],["Explain code","Explain the selected file in plain English."],["Review architecture","Review my project structure and suggest improvements."]].map(item=><button key={item[0]} className="starter-card" onClick={()=>send(item[1],{agent:page==="agent"})}><span>{item[0]}</span><ChevronRight size={15} className="starter-arrow"/><small>{item[1]}</small></button>)}</div>}
              {messages.map((m,i)=><div className={"message-row "+m.role} key={i}><div className="message-avatar">{m.role==="assistant"?<span>&lt;/&gt;</span>:(profile.initials||"D")}</div><div className="message-body"><div className="message-meta">{m.role==="assistant"?"Syntaxa":profile.name}<span>{new Date(m.time).toLocaleTimeString([],{hour:"2-digit",minute:"2-digit"})}</span></div><pre className="message-text">{m.content}</pre></div><button className="copy-btn" onClick={()=>{navigator.clipboard.writeText(m.content);setCopied(i);setTimeout(()=>setCopied(-1),1000)}}>{copied===i?<Check size={14}/>:<Copy size={14}/>}</button></div>)}
              {busy&&<div className="message-row assistant"><div className="message-avatar">&lt;/&gt;</div><div className="message-body"><div className="message-meta">Syntaxa <span>Working</span></div><div className="thinking"><span></span><span></span><span></span></div></div></div>}
            </div>
            {page==="agent"&&<div className="agent-live-panel">
              <div className="agent-live-header"><div><span className={"agent-live-pulse "+(agentRunning?"active":"")}></span><div className="agent-live-heading-copy"><b>Live workspace</b><small>{agentRunning?"Changes are saved as the agent works":"Ready for a task · open a project to begin"}</small></div></div><button className="agent-stop-btn" disabled={!agentRunning} onClick={()=>window.syntaxa.cancelAgent()}><X size={14}/> Stop agent</button></div>
              <div className="agent-live-grid">
                <section className="agent-activity-pane"><div className="agent-pane-title"><span>ACTIVITY</span><small>{agentEvents.length} events</small></div><div className="agent-event-list">{agentEvents.length?agentEvents.slice(-8).reverse().map((event,index)=><div className="agent-event-row" key={index}><span className={"agent-event-icon "+event.event}>{event.event==="file_changed"?<Save size={13}/>:event.event==="tool_started"?<Wrench size={13}/>:event.event==="task_finished"?<Check size={13}/>:event.event==="command_started"?<Terminal size={13}/>:<Activity size={13}/>}</span><span className="agent-event-label">{event.label||event.message||event.event}</span><small>{new Date(event.timestamp||Date.now()).toLocaleTimeString([],{hour:"2-digit",minute:"2-digit",second:"2-digit"})}</small></div>):<div className="agent-event-empty">File reads, saves and test runs will appear here while Syntaxa works.</div>}</div></section>
                <section className="agent-preview-pane"><div className="agent-pane-title"><span>LIVE FILE PREVIEW</span><small>{liveFile||"Waiting for first edit"}</small></div>{liveFile?<Editor height="238px" theme="vs-dark" language={lang(liveFile)} value={liveContent} options={{readOnly:true,minimap:{enabled:false},wordWrap:"on",automaticLayout:true,scrollBeyondLastLine:false,padding:{top:12},fontSize:12,fontFamily:"Cascadia Code, Consolas, monospace",lineNumbers:"on"}}/>:<div className="agent-preview-empty"><Code2 size={22}/><b>Your code changes will show here</b><span>When Syntaxa saves a file, its latest contents appear in this preview.</span></div>}</section>
              </div>
            </div>}
            <div className="composer-wrap"><div className="composer"><textarea value={input} onChange={e=>setInput(e.target.value)} onKeyDown={e=>{if(e.key==="Enter"&&!e.shiftKey){e.preventDefault();send(input,{agent:page==="agent"});}}} placeholder={page==="agent"?"Describe what you want built or changed in your open project...":"Message Syntaxa..."} rows={2}/><div className="composer-bottom"><div className="composer-hints"><span><kbd>Enter</kbd> to send</span><span><kbd>Shift + Enter</kbd> for new line</span>{rootName&&<span className="context-label"><Folder size={12}/>{rootName}</span>}</div><button className="send-btn" disabled={busy||!input.trim()} onClick={()=>send(input,{agent:page==="agent"})}>{busy?<Loader2 className="spin" size={17}/>:<Send size={17}/>}</button></div></div><div className="disclaimer">AI can make mistakes. Review generated code before using it.</div></div>
          </motion.div>}

          {(page==="projects"||page==="editor")&&<motion.div key="projects" className="page project-page" initial={{opacity:0,y:8}} animate={{opacity:1,y:0}} exit={{opacity:0,y:-5}}>
            <div className="page-title-row"><div><div className="eyebrow">LOCAL DEVELOPMENT</div><h1>{page==="editor"?"Code editor":"Your projects"}</h1><p>{project||"Open a folder on your computer to get started."}</p></div><button className="primary-btn" onClick={chooseProject}><FolderOpen size={15}/>{project?"Change folder":"Open folder"}</button></div>
            {!project?<div className="empty-state"><FolderOpen size={32}/><h3>No project opened</h3><p>Open a local folder to browse and edit its files.</p><button className="secondary-btn" onClick={chooseProject}>Choose project folder</button></div>:
            <div className="workspace"><div className="file-panel"><div className="panel-title"><span>EXPLORER</span><button className="icon-btn" onClick={()=>refresh()}><Activity size={14}/></button></div><div className="root-name"><FolderOpen size={14}/>{rootName}</div><div className="file-list">{files.map(f=><button key={f.path} className={"file-item "+(selectedFile===f.path?"selected":"")} style={{paddingLeft:12+(f.path.split("/").length-1)*13}} onClick={()=>!f.directory&&openFile(f.path)}>{f.directory?<Folder size={14}/>:<FileCode2 size={14}/>}<span>{f.path.split("/").pop()}</span></button>)}</div></div>
              <div className="editor-panel">{selectedFile?<><div className="editor-toolbar"><div><FileCode2 size={14}/>{selectedFile}{dirty&&<span className="dirty-dot"></span>}</div><button className="save-btn" onClick={saveFile} disabled={!dirty}><Save size={14}/> Save</button></div><Editor height="100%" theme="vs-dark" language={lang(selectedFile)} value={content} onChange={v=>setContent(v||"")} options={{fontSize:settings.fontSize||14,minimap:{enabled:false},wordWrap:"on",automaticLayout:true,scrollBeyondLastLine:false,padding:{top:16},fontFamily:"Cascadia Code, Consolas, monospace"}}/></>:<div className="empty-editor"><Code2 size={25}/><b>Select a file to edit</b><span>Choose a file from the explorer.</span></div>}</div>
            </div>}
          </motion.div>}

          {page==="terminal"&&<motion.div key="terminal" className="page terminal-page" initial={{opacity:0,y:8}} animate={{opacity:1,y:0}} exit={{opacity:0,y:-5}}>
            <div className="page-title-row"><div><div className="eyebrow">COMMAND LINE</div><h1>Terminal</h1><p>{project||"Open a project first to select its working directory."}</p></div><select className="terminal-select" value={shell} onChange={e=>setShell(e.target.value)}><option value="cmd">Command Prompt</option><option value="powershell">PowerShell</option></select></div>
            <div className="terminal-window"><div className="terminal-bar"><div><i></i><i></i><i></i><span>{shell==="cmd"?"cmd.exe":"PowerShell"}</span></div><button className="icon-btn" onClick={()=>setTerminalText("")}><Trash2 size={14}/></button></div><pre className="terminal-output">{terminalText}</pre><div className="terminal-input-row"><span>{shell==="cmd"?">":"PS >"}</span><input value={command} onChange={e=>setCommand(e.target.value)} onKeyDown={e=>e.key==="Enter"&&runCommand()} placeholder="Enter a command..."/><button className="send-btn" onClick={runCommand}><ArrowUp size={16}/></button></div></div>
            <div className="bottom-note"><Shield size={15}/> Commands run only after you confirm them. Be careful with commands that modify or delete files.</div>
          </motion.div>}

          {page==="settings"&&<motion.div key="settings" className="page settings-page" initial={{opacity:0,y:8}} animate={{opacity:1,y:0}} exit={{opacity:0,y:-5}}>
            <div className="page-title-row"><div><div className="eyebrow">PREFERENCES</div><h1>Settings</h1><p>Configure your Syntaxa workspace.</p></div><button className="primary-btn" onClick={saveSettings}><Save size={15}/> Save settings</button></div>
            <section className="settings-card"><div className="settings-section-title"><div className="settings-icon"><Cpu size={17}/></div><div><h3>AI providers</h3><p>Connect AI providers and store API keys securely on this PC.</p></div></div>
              <label className="field-label">Default provider<select value={settings.provider} onChange={e=>setSettings(s=>({...s,provider:e.target.value}))}><option value="groq">Groq</option><option value="gemini">Google Gemini</option><option value="openrouter">OpenRouter</option></select></label>
              <div className="settings-two"><label className="field-label">Groq model ID<input value={settings.groqModel} onChange={e=>setSettings(s=>({...s,groqModel:e.target.value}))}/></label><label className="field-label">Gemini model ID<input value={settings.geminiModel} onChange={e=>setSettings(s=>({...s,geminiModel:e.target.value}))}/></label></div>
              <div className="settings-two"><label className="field-label">Groq API key <span className="key-status">{settings.groqConfigured ? (settings.groqKeySource==="environment" ? "● From environment" : "● Saved on this PC") : "○ Not configured"}</span><input type="password" value={keys.groq} onChange={e=>setKeys(s=>({...s,groq:e.target.value}))} placeholder="Paste a Groq API key"/></label><label className="field-label">Gemini API key <span className="key-status">{settings.geminiConfigured ? (settings.geminiKeySource==="environment" ? "● From environment" : "● Saved on this PC") : "○ Not configured"}</span><input type="password" value={keys.gemini} onChange={e=>setKeys(s=>({...s,gemini:e.target.value}))} placeholder="Paste a Gemini API key"/></label></div>
              <div className="settings-two"><label className="field-label">OpenRouter API key <span className="key-status">{settings.openrouterConfigured ? (settings.openrouterKeySource==="environment" ? "● From environment" : "● Saved on this PC") : "○ Not configured"}</span><input type="password" value={keys.openrouter} onChange={e=>setKeys(s=>({...s,openrouter:e.target.value}))} placeholder="Paste your OpenRouter key"/></label><label className="field-label">OpenRouter model ID<input value={settings.openrouterModel} onChange={e=>setSettings(s=>({...s,openrouterModel:e.target.value}))} placeholder="Choose a model from AI Updates"/></label></div>
              <div className="settings-two">{[{id:"deepseek",name:"DeepSeek"},{id:"mistral",name:"Mistral AI"},{id:"cohere",name:"Cohere"},{id:"nvidia",name:"NVIDIA NIM"}].map(item=><label className="field-label" key={item.id}>{item.name} API key <span className="key-status">{settings.providerConfigured?.[item.id]?"● Saved/configured":"○ Optional · catalog access"}</span><input type="password" value={keys[item.id]} onChange={e=>setKeys(s=>({...s,[item.id]:e.target.value}))} placeholder={"Paste "+item.name+" API key (optional)"} /></label>)}</div>
              <div className="settings-two"><label className="field-label">Cloudflare API token<input type="password" value={keys.cloudflare} onChange={e=>setKeys(s=>({...s,cloudflare:e.target.value}))} placeholder="Workers AI read token"/></label><label className="field-label">Cloudflare Account ID<input value={settings.cloudflareAccountId||""} onChange={e=>setSettings(s=>({...s,cloudflareAccountId:e.target.value}))} placeholder="Account ID"/></label></div>
              <div className="inline-note"><Shield size={14}/> API keys entered here are encrypted with Windows secure storage. They are used only by the desktop main process and are never sent to the renderer as plaintext.</div>
              <div className="secret-explainer">GitHub Actions secrets are only available inside GitHub workflows. They are not sent to installed copies of Syntaxa and must never be embedded in a public installer. For the downloaded app, paste your own keys above; they stay encrypted on this PC.</div>
            </section>
            <section className="settings-card"><div className="settings-section-title"><div className="settings-icon"><Monitor size={17}/></div><div><h3>Appearance</h3><p>Personalize your editor environment.</p></div></div><div className="settings-two"><label className="field-label">Theme<select value={settings.theme} onChange={e=>setSettings(s=>({...s,theme:e.target.value}))}><option value="dark">Dark</option><option value="light">Light</option></select></label><label className="field-label">Editor font size<input type="number" min="10" max="24" value={settings.fontSize} onChange={e=>setSettings(s=>({...s,fontSize:Number(e.target.value)}))}/></label></div><label className="toggle-row"><span><b>Interface animations</b><small>Use subtle page and panel transitions.</small></span><input type="checkbox" checked={settings.animations} onChange={e=>setSettings(s=>({...s,animations:e.target.checked}))}/></label></section>
            <div className="settings-foot">Provider rate limits and API costs are controlled by each provider, not Syntaxa. Model catalog sync does not make inference requests.</div>
          </motion.div>}

          {page==="account"&&<motion.div key="account" className="page settings-page" initial={{opacity:0,y:8}} animate={{opacity:1,y:0}} exit={{opacity:0,y:-5}}>
            <div className="page-title-row"><div><div className="eyebrow">LOCAL PROFILE</div><h1>Account</h1><p>A profile stored on this Windows device.</p></div></div>
            <section className="settings-card account-card"><div className="avatar large">{profile.initials||"D"}</div><label className="field-label">Display name<input value={profile.name} onChange={e=>setProfile(s=>({...s,name:e.target.value,initials:(e.target.value.trim()[0]||"D").toUpperCase()}))}/></label><div className="inline-note"><Shield size={14}/> This is a local profile, not online authentication.</div></section>
          </motion.div>}

          {page==="models"&&<motion.div key="models" className="page settings-page" initial={{opacity:0,y:8}} animate={{opacity:1,y:0}} exit={{opacity:0,y:-5}}>
            <div className="page-title-row"><div><div className="eyebrow">MODEL ROUTING</div><h1>AI models</h1><p>Choose which provider powers your conversations.</p></div><button className="primary-btn" onClick={()=>setPage("settings")}><Settings size={15}/> Configure providers</button></div>
            <div className="model-grid">{[{id:"groq",name:"Groq",description:"Fast inference for coding and chat.",model:settings.groqModel,ready:settings.groqConfigured},{id:"gemini",name:"Google Gemini",description:"Vision analysis and general reasoning.",model:settings.geminiModel,ready:settings.geminiConfigured},{id:"openrouter",name:"OpenRouter",description:"Use models from its aggregated catalog. Model IDs can be selected in AI Updates.",model:settings.openrouterModel||"Choose a model in AI Updates",ready:settings.openrouterConfigured}].map(m=><div className={"model-card "+(settings.provider===m.id?"chosen":"")} key={m.id}><div className="model-logo">{m.id==="groq"?<Zap size={21}/>:m.id==="gemini"?<Sparkles size={21}/>:<Cpu size={21}/>}</div><div className="model-name">{m.name}</div><p>{m.description}</p><code>{m.model}</code><span className={"model-status "+(m.ready?"ok":"")}>{m.ready?"API key configured":"API key needed"}</span><button className="secondary-btn" onClick={()=>{setSettings(current=>({...current,provider:m.id}));window.syntaxa.saveSettings({provider:m.id}).catch(e=>setError(e.message));}}>{settings.provider===m.id?"Selected":"Use provider"}</button></div>)}</div>
          </motion.div>}

          {page==="updates"&&<motion.div key="updates" className="page settings-page updates-page" initial={{opacity:0,y:8}} animate={{opacity:1,y:0}} exit={{opacity:0,y:-5}}>
            <div className="page-title-row"><div><div className="eyebrow">MODEL DISCOVERY</div><h1>AI Updates</h1><p>Keep provider catalogs, model availability and published pricing information fresh.</p></div><button className="primary-btn" onClick={checkModelUpdates} disabled={catalogBusy}><RefreshCw size={15} className={catalogBusy?"spin":""}/>{catalogBusy?"Checking...":"Check for updates"}</button></div>
            <section className="settings-card update-control-card">
              <div className="update-control-copy"><div><h3>Automatic model updates</h3><p>Syntaxa checks once every 24 hours while the desktop app is running. It also checks at startup when the last check is older than 24 hours.</p></div><label className="update-toggle"><input type="checkbox" checked={settings.autoModelUpdates!==false} onChange={e=>setAutomaticUpdates(e.target.checked)}/><span>{settings.autoModelUpdates!==false?"On":"Off"}</span></label></div>
              <div className="update-meta-row"><span><Clock3 size={13}/> Last checked: {modelCatalog.lastCheckedAt?new Date(modelCatalog.lastCheckedAt).toLocaleString():"Not checked yet"}</span><span>Next check: {modelCatalog.nextCheckAt?new Date(modelCatalog.nextCheckAt).toLocaleString():(settings.autoModelUpdates===false?"Automatic updates are off":"After the first successful check")}</span></div>
            </section>
            <div className="catalog-stat-grid">
              <div className="catalog-stat"><small>DISCOVERED MODELS</small><b>{(modelCatalog.models||[]).length.toLocaleString()}</b><span>Across synced providers</span></div>
              <div className="catalog-stat"><small>FREE LISTED</small><b>{(modelCatalog.models||[]).filter(m=>m.pricingStatus==="free").length.toLocaleString()}</b><span>Price is explicitly zero</span></div>
              <div className="catalog-stat"><small>PAID LISTED</small><b>{(modelCatalog.models||[]).filter(m=>m.pricingStatus==="paid").length.toLocaleString()}</b><span>Published pricing is non-zero</span></div>
              <div className="catalog-stat"><small>UNKNOWN PRICING</small><b>{(modelCatalog.models||[]).filter(m=>m.pricingStatus==="unknown").length.toLocaleString()}</b><span>Not published by this catalog</span></div>
            </div>
            <section className="settings-card">
              <div className="settings-section-title"><div className="settings-icon"><Activity size={17}/></div><div><h3>Provider synchronization</h3><p>Each provider is queried through its documented model-list API. Unconfigured providers are skipped.</p></div></div>
              <div className="provider-status-grid">{(modelCatalog.providers||[]).map(provider=><div className="provider-status-card" key={provider.id}><div><b>{provider.name}</b><span>{provider.description}</span></div><small className={"provider-state "+provider.status}>{provider.status==="connected"?"Synced":provider.status==="not_configured"?"Key needed":provider.status==="unsupported"?"Catalog unavailable":"Sync error"}</small><em>{provider.modelCount||0} models</em>{provider.error&&<p className="provider-error">{provider.error}</p>}</div>)}</div>
            </section>
            <section className="settings-card">
              <div className="settings-section-title"><div className="settings-icon"><Cpu size={17}/></div><div><h3>Model catalog</h3><p>Prices are shown per one million tokens when the source provides them. Unknown never means free.</p></div></div>
              <div className="catalog-toolbar"><label className="catalog-search"><Search size={15}/><input value={modelQuery} onChange={e=>setModelQuery(e.target.value)} placeholder="Search models, IDs, providers..."/></label><select value={modelFilter} onChange={e=>setModelFilter(e.target.value)}><option value="all">All pricing</option><option value="free">Free only</option><option value="paid">Paid only</option><option value="unknown">Unknown pricing</option></select></div>
              <div className="catalog-table-wrap"><table className="catalog-table"><thead><tr><th>MODEL</th><th>PROVIDER</th><th>CONTEXT</th><th>INPUT / OUTPUT · USD / 1M</th><th>PRICE</th><th></th></tr></thead><tbody>
                {filteredCatalogModels.map(model=><tr key={model.providerId+"::"+model.id}><td><b>{model.name}</b><code>{model.id}</code>{model.deprecated&&<small className="deprecated-label">Deprecated</small>}</td><td>{model.providerName}{model.publisher&&model.providerId==="openrouter"?<small className="publisher-label">{model.publisher}</small>:null}</td><td>{model.contextLength?model.contextLength.toLocaleString():"—"}</td><td>{model.pricingStatus==="unknown"?"Unknown":("$"+Number(model.inputPerMillion).toFixed(4)+" / $"+Number(model.outputPerMillion).toFixed(4))}</td><td><span className={"price-pill "+model.pricingStatus}>{model.pricingStatus==="free"?"FREE":model.pricingStatus==="paid"?"PAID":"UNKNOWN"}</span></td><td><button className="catalog-use-btn" onClick={()=>useCatalogModel(model)} disabled={!["openrouter","groq","gemini"].includes(model.providerId)}>Use</button></td></tr>)}
                {filteredCatalogModels.length===0&&<tr><td colSpan="6" className="catalog-empty">{(modelCatalog.models||[]).length?"No models match this filter.":"No models discovered yet. Check for updates to load the OpenRouter catalog."}</td></tr>}
              </tbody></table></div>
              {(modelCatalog.models||[]).length>100&&<p className="catalog-footnote">Showing the first 100 matches. Narrow your search to find other models.</p>}
            </section>
            <section className="settings-card">
              <div className="settings-section-title"><div className="settings-icon"><History size={17}/></div><div><h3>Update history</h3><p>New models, removals, pricing changes and metadata changes.</p></div></div>
              <div className="catalog-history">{(modelCatalog.updates||[]).slice(0,30).map((item,index)=><div className="catalog-history-row" key={item.timestamp+"-"+item.type+"-"+item.modelId+"-"+index}><span className={"history-type "+item.type}>{item.type}</span><div><b>{item.modelName||item.modelId}</b><small>{item.providerName} · {item.details}</small></div><time>{new Date(item.timestamp).toLocaleString()}</time></div>)}{!(modelCatalog.updates||[]).length&&<div className="catalog-empty">No changes recorded yet. New discoveries and catalog changes will appear here.</div>}</div>
            </section>
          </motion.div>}
          {page==="history"&&<motion.div key="history" className="page settings-page" initial={{opacity:0,y:8}} animate={{opacity:1,y:0}} exit={{opacity:0,y:-5}}>
            <div className="page-title-row"><div><div className="eyebrow">RECENT ACTIVITY</div><h1>History</h1><p>Your recent messages on this device.</p></div><button className="secondary-btn" onClick={()=>{if(window.confirm("Clear all local chat history?"))newChat();}}><Trash2 size={15}/> Clear history</button></div>
            <div className="history-list">{messages.filter(m=>m.role==="user").map((m,i)=><button className="history-item" key={i} onClick={()=>setPage("chat")}><MessageSquare size={16}/><span>{m.content}</span><small>{new Date(m.time).toLocaleString()}</small></button>)}{messages.length===0&&<div className="empty-state"><History size={28}/><h3>No history yet</h3><p>Your recent conversations will appear here.</p></div>}</div>
          </motion.div>}
        </AnimatePresence>
      </div>
      <footer className="statusbar"><div><span className="status-dot"></span>{project?"Project open":"No project opened"}<span className="status-separator">|</span>{settings.provider==="gemini"?"Google Gemini":"Groq"}</div><div><span>SYNTAXA AI</span><span className="status-separator">|</span><span>Since 2026</span></div></footer>
    </main>
  </div>;
}