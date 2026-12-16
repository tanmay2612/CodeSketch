import React, { useEffect, useRef, useState } from "react";
import Editor from "@monaco-editor/react";
import { editor } from "monaco-editor";
import { HTTP_Backend } from "@/config";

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
  canEdit = false,
}) => {
  const editorRef = useRef<editor.IStandaloneCodeEditor | null>(null);
  const [output, setOutput] = useState<string>("");
  const isLocalChange = useRef<boolean>(false);

  const editable = useRef(canEdit);
  useEffect(() => {
    editable.current = canEdit;
    editorRef.current?.updateOptions({readOnly: !canEdit});
  }, [canEdit]);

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

  // Handle editor mount
  const handleEditorDidMount = (editor: editor.IStandaloneCodeEditor) => {
    editorRef.current = editor;

    editor.onDidChangeModelContent(() => {
      const code = editor.getValue();
      if (editable.current && socket.readyState === 1 && code !== undefined && !isLocalChange.current) {
        socket.send(
          JSON.stringify({
            type: "code_change",
            code,
            roomId,
          }),
        );
      }
      isLocalChange.current = false;
    });
  };

  // Handle WebSocket messages
  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      const message = JSON.parse(event.data);
      if (message.type === "code_change" && message.roomId === roomId) {
        const code = message.code;
        if (editorRef.current && code !== editorRef.current.getValue()) {
          isLocalChange.current = true;
          editorRef.current.setValue(code);
        }
      }
    };

    socket.addEventListener("message", handleMessage);

    return () => {
      socket.removeEventListener("message", handleMessage);
    };
  }, [roomId, socket]);

  const [running, setRunning] = useState(false);
  const [stdin, setStdin] = useState("");
  const runCode = async () => {
    const code = editorRef.current?.getValue();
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
          <span className="text-white text-sm">Code Editor</span>
          <select
            value={language}
            onChange={(e) =>
              onLanguageChange(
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
          path={language} defaultValue={getDefaultCode(language)}
          language={language}
          theme="vs-dark"
          options={{
            readOnly: !canEdit,
            minimap: { enabled: false },
            fontSize: 14,
            scrollBeyondLastLine: false,
            lineNumbers: "on",
            roundedSelection: true,
            automaticLayout: true,
          }}
          onMount={handleEditorDidMount}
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
