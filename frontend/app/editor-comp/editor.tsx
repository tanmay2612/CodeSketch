import React, { useEffect, useRef, useState } from "react";
import Editor from "@monaco-editor/react";

import { HTTP_Backend } from "@/config";

// Reapply the local change against the server's newer revision.
function change(before:string, after:string) {
  let start = 0, end = before.length, tail = after.length;
  while (start < end && start < tail && before[start] === after[start]) start++;
  while (end > start && tail > start && before[end-1] === after[tail-1]) { end--; tail--; }
  return {start,end,text:after.slice(start,tail)};
}

function rebase(base:string, local:string, remote:string) {
  if (local === remote || local === base) return remote;
  const a = change(base,local), b = change(base,remote);
  const delta = remote.length - base.length;
  if (b.end <= a.start)
    return remote.slice(0,a.start+delta) + a.text + remote.slice(a.end+delta);
  if (a.end <= b.start)
    return remote.slice(0,a.start) + a.text + remote.slice(a.end);
  // Keep both insertions when replacement ranges overlap.
  return remote.slice(0,Math.min(a.start,b.start)) + b.text + a.text +
    remote.slice(Math.max(a.end,b.end)+delta);
}

interface MonacoEditorProps {
  roomId: string;
  socket: WebSocket;
  canEdit?: boolean;
  language: "javascript" | "python" | "cpp";
  onLanguageChange: (lang: "javascript" | "python" | "cpp") => void;
}

export const MonacoEditor: React.FC<MonacoEditorProps> = ({
  roomId,
  socket,
  language,
  onLanguageChange,
}) => {
  const [output, setOutput] = useState<string>("");
  const languages = [
    { id: "javascript", label: "JavaScript" },
    { id: "python", label: "Python" },
    { id: "cpp", label: "C++" },
  ] as const;

  // Get default code based on language
  const getDefaultCode = (lang: string): string => {
    switch (lang) {
      case "javascript":
        return 'console.log("Hello, World!");';
      case "python":
        return 'print("Hello, World!")';
      case "cpp":
        return '#include <iostream>\n\nint main() {\n    std::cout << "Hello, World!" << std::endl;\n    return 0;\n}';
      default:
        return "";
    }
  };

  type Language = MonacoEditorProps["language"];
  const [doc, setDoc] = useState<{lang:Language; text:string} | null>(null);
  const [notice,setNotice] = useState("Syncing…");
  const actions = useRef<{edit:(text:string)=>void;select:(lang:Language)=>void}>({edit:()=>{},select:()=>{}});
  const choose = useRef(onLanguageChange);
  choose.current = onLanguageChange;

  useEffect(() => {
    let lang: Language | undefined;
    let revision = 0;
    let base = "";
    let draft = "";
    let sent: string | undefined;
    let queued: Language | undefined;
    function send(data: object) {
      if (socket.readyState === WebSocket.OPEN)
        socket.send(JSON.stringify({...data, roomId}));
      else setNotice("Disconnected");
    }
    function flush() {
      if (!lang || sent !== undefined) return;
      if (draft.length > 50000) { setNotice("Limit 50,000 characters"); return; }
      if (draft !== base) {
        sent = draft;
        send({type:"code_change",language:lang,code:draft,revision});
      } else if (queued) {
        send({type:"code_language",language:queued});
        queued = undefined;
      }
    }
    actions.current = {
      edit(text) {
        if (!lang || draft === text) return;
        draft = text;
        setDoc({lang,text});
        flush();
      },
      select(next) { queued = next; flush(); }
    };
    function receive(event: MessageEvent) {
      const d = JSON.parse(event.data);
      if (d.type !== "code_state" || String(d.roomId) !== String(roomId)) return;
      const next: Language = d.language;
      if (!["javascript","cpp","python"].includes(next)) return;
      if (lang && lang !== next && !d.select) return;
      const remote = d.code ?? getDefaultCode(next);
      if (lang !== next) {
        lang = next;
        choose.current(next);
        draft = remote;
        sent = undefined;
        queued = undefined;
        setNotice("");
      } else if (d.ack) {
        sent = undefined;
        setNotice("");
      } else if (sent !== undefined && !d.conflict) {
        // The server will reject our stale revision and return the latest text.
        return;
      } else if (d.conflict && sent !== undefined) {
        draft = rebase(base,draft,remote);
        sent = undefined;
        setNotice(draft === remote ? "" : "Merging…");
      } else {
        draft = remote;
        setNotice("");
      }
      revision = d.revision;
      base = remote;
      setDoc({lang:next,text:draft});
      flush();
    }
    function load() { send({type:"get_code"}); }
    function offline() { setNotice("Disconnected"); }
    setDoc(null);
    socket.addEventListener("message",receive);
    socket.addEventListener("close",offline);
    if (socket.readyState === WebSocket.OPEN) load();
    else socket.addEventListener("open",load);
    return () => {
      socket.removeEventListener("message",receive);
      socket.removeEventListener("close",offline);
      socket.removeEventListener("open",load);
    };
  }, [socket,roomId]);

  const [running, setRunning] = useState(false);
  const [stdin, setStdin] = useState("");
  const runCode = async () => {
    const code = doc?.text;
    const token = localStorage.getItem("token");
    if (!token) return setOutput("Sign in to run code.");
    if (!code?.trim()) return setOutput("Enter some code first.");
    setRunning(true);
    setOutput("Running…");
    try {
      const response = await fetch(HTTP_Backend + "/execute-code", {
        method:"POST", headers:{"Content-Type":"application/json", Authorization:token},
        body:JSON.stringify({language, code, stdin})
      });
      const data = await response.json().catch(() => null);
      setOutput(response.ok ? data?.output || "(No output)" :
        response.status === 401 ? "Please sign in again." : data?.message || "Check the HTTP backend.");
    } catch {
      setOutput("Could not reach the HTTP backend.");
    } finally { setRunning(false); }
  };

  return (
    <div className="h-full flex flex-col overflow-hidden">
      <div className="bg-[#1e1e1e] p-2 flex justify-between items-center">
        <div className="flex items-center space-x-4">
          <span className="text-white text-sm">{notice || "Live editor"}</span>
          <select
            value={language}
            onChange={(e) =>
              actions.current.select(
                e.target.value as "javascript" | "python" | "cpp",
              )
            }
            className="bg-[#2d2d2d] text-white text-sm px-2 py-1 rounded border border-[#3d3d3d] focus:outline-none focus:border-[#007acc] cursor-pointer">
            {languages.map((lang) => (
              <option key={lang.id} value={lang.id}>
                {lang.label}
              </option>
            ))}
          </select>
        </div>
        <button
          disabled={running} onClick={runCode}
          className="px-4 py-1.5 bg-[#007acc] text-white rounded hover:bg-[#005999] transition-colors">
          {running ? "Running…" : "Run Code"}
        </button>
      </div>
      <div className="flex-grow min-h-0">
        <Editor
          height="100%"
          value={doc?.text ?? ""}
          language={language}
          theme="vs-dark"
          options={{
            readOnly: !doc || notice === "Disconnected",
            minimap: { enabled: false },
            fontSize: 14,
            scrollBeyondLastLine: false,
            lineNumbers: "on",
            roundedSelection: true,
            automaticLayout: true,
          }}
          onChange={value => actions.current.edit(value ?? "")}
        />
      </div>
      <textarea className="bg-zinc-900 text-white p-2" aria-label="Standard input" rows={2} placeholder="Standard input (optional)" value={stdin} onChange={e => setStdin(e.target.value)} />
      <div className="h-48 bg-[#1e1e1e] text-white p-2 font-mono text-sm">
        <div className="mb-2 text-gray-400">Output:</div>
        <div className="whitespace-pre-wrap overflow-y-auto max-h-36">
          {output}
        </div>
      </div>
    </div>
  );
};
