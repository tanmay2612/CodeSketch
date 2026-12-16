import { useEffect, useRef, useState } from "react";
import { Code2Icon, ChevronLeft, MessageCircle, Users } from "lucide-react";
import { Game } from "@/draw/Game";
import axios from "axios";
import { HTTP_Backend } from "@/config";
import { MonacoEditor } from "@/app/editor-comp/editor";
import { VoiceChat } from "./VoiceChat";
import { Topbar } from "./TopBar";
import ChatInterface from "@/app/chat/chat";

export type Tool = "circle" | "rect" | "pencil" | "eraser" | "move";

export function Canvas({
  roomId,
  socket,
  username
}: {
  socket: WebSocket;
  roomId: string;
  username: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [game, setGame] = useState<Game>();
  const [selectedTool, setSelectedTool] = useState<Tool>("circle");
  const [language, setLanguage] = useState<"javascript" | "python" | "cpp">("javascript");
  const [showEditor, setShowEditor] = useState(false);
  const [isChatOpen, setIsChatOpen] = useState(false);

  useEffect(() => {
    game?.setTool(selectedTool);
  }, [selectedTool, game]);

  useEffect(() => {
    if (canvasRef.current) {
      const g = new Game(canvasRef.current, roomId, socket);
      setGame(g);

      return () => {
        g.destroy();
      };
    }
  }, [canvasRef, roomId, socket]);

  const [screen, setScreen] = useState(1200);
  const [widths, setWidths] = useState({editor:0,chat:0});
  useEffect(() => {
    function measure() { setScreen(window.innerWidth); }
    measure();
    window.addEventListener("resize",measure);
    return () => window.removeEventListener("resize",measure);
  }, []);
  const split = showEditor && isChatOpen;
  const gap = Math.min(64, screen * 0.06);
  const available = screen - gap;
  const minEditor = Math.min(340, split ? available * 0.54 : available);
  const minChat = Math.min(260, split ? available * 0.46 : available);
  const preferred = Math.round(screen / 4);
  const clamp = (n:number, low:number, high:number) => Math.max(low,Math.min(high,n));
  const editorWidth = clamp(widths.editor || preferred,minEditor,available - (split ? minChat : 0));
  const chatWidth = clamp(widths.chat || preferred,minChat,available - (split ? editorWidth : 0));

  function grip(side:"editor"|"chat") {
    const left = side === "editor";
    const size = left ? editorWidth : chatWidth;
    const low = left ? minEditor : minChat;
    const high = available - (split ? (left ? chatWidth : editorWidth) : 0);
    const resize = (value:number) => {
      const width = clamp(value,low,high);
      setWidths(old => ({...(split ? {editor:editorWidth,chat:chatWidth} : old),[side]:width}));
    };
    return (
      <div role="separator" aria-label={left ? "Resize code editor" : "Resize chat"}
        aria-orientation="vertical" tabIndex={0}
        aria-valuemin={Math.round(low)} aria-valuemax={Math.round(high)} aria-valuenow={Math.round(size)}
        title="Drag to resize · Double-click to reset"
        className="fixed top-0 bottom-0 z-40 flex w-3 cursor-col-resize touch-none select-none items-center justify-center hover:bg-sky-500/30 focus-visible:bg-sky-500/40"
        style={left ? {left:size-6} : {right:size-6}}
        onPointerDown={e => {
          if (e.button !== 0) return;
          e.preventDefault();
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={e => {
          if (e.currentTarget.hasPointerCapture(e.pointerId))
            resize(left ? e.clientX : screen-e.clientX);
        }}
        onDoubleClick={() => resize(preferred)}
        onKeyDown={e => {
          if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
          e.preventDefault();
          resize(size + ((e.key === "ArrowRight") === left ? 24 : -24));
        }}>
        <span className="h-16 w-1 rounded-full bg-sky-500 shadow" />
      </div>
    );
  }

  return (
    <div className="h-screen relative flex overflow-hidden" style={{"--chat-width":chatWidth+"px"} as React.CSSProperties}>
      {showEditor && grip("editor")}
      {isChatOpen && grip("chat")}
      {/* Code Editor */}
      {showEditor && (
        <div style={{width:editorWidth}} className={`h-full fixed left-0 top-0 transform transition-transform duration-300 z-20 overflow-hidden`}>
          <MonacoEditor
            roomId={roomId}
            socket={socket}
            language={language}
            onLanguageChange={setLanguage}
          />
          <button
            aria-label="Close code editor" onClick={() => setShowEditor(false)}
            className="absolute right-2 top-1/2 transform -translate-y-1/2 bg-black text-white p-3 rounded-full shadow-lg hover:bg-red-700 transition-colors"
          >
            <ChevronLeft />
          </button>
        </div>
      )}

      {/* Code Editor Toggle Button */}
      {!showEditor && (
        <button
          aria-label="Open code editor" title="Open code editor"
          onClick={() => setShowEditor(true)}
          className="fixed left-4 top-4 z-30 bg-black text-white rounded-xl shadow-lg p-2.5 hover:bg-gray-700 transition-colors"
        >
          <Code2Icon className="w-6 h-6 text-white" strokeWidth={2.25} />
        </button>
      )}

      <ChatInterface key={roomId} isChatOpen={isChatOpen} setIsChatOpen={setIsChatOpen}
        socket={socket} roomId={roomId} username={username} />

    {/* Chat Toggle Button */}
    {!isChatOpen && (
      <button
        aria-label="Open messages" title="Open messages"
        onClick={() => setIsChatOpen(true)}
        className="fixed right-4 top-4 z-30 bg-black text-white rounded-xl shadow-lg p-2.5 hover:bg-gray-700 transition-colors"
      >
        <MessageCircle className="w-6 h-6 text-white" strokeWidth={2.25} />
      </button>
    )}

      <RoomMembers socket={socket} roomId={roomId} hidden={isChatOpen} />

      {/* Voice Chat */}
      <VoiceChat roomId={roomId} socket={socket} />

      {/* Canvas and Topbar */}
      <div className={`h-full w-full transition-all duration-300 ${showEditor ? "pl-1/4" : ""} ${isChatOpen ? "pr-1/4" : ""}`}>
        <canvas
          ref={canvasRef}
          width={window.innerWidth}
          height={window.innerHeight}
          className="absolute top-0 left-0"
        />
        <Topbar
          selectedTool={selectedTool}
          setSelectedTool={setSelectedTool}
          game={game}
          roomId={roomId}
        />
      </div>
    </div>
  );
}

export async function clearCanvas(roomId: string) {
  const response = await axios.post(`${HTTP_Backend}/clear`, {
    data: {
      roomId,
    },
  }, {headers:{Authorization: localStorage.getItem("token") || ""}});
  if (response.status === 200) {
    console.log("Canvas cleared successfully!");
    window.location.reload();
  }
}
type RoomMember = { username: string; self: boolean; host: boolean };

function RoomMembers({socket, roomId, hidden}: {
  socket: WebSocket; roomId: string; hidden: boolean;
}) {
  const [members, setMembers] = useState<RoomMember[] | null>(null);
  const [open, setOpen] = useState(false);
  const [offline, setOffline] = useState(false);
  const panel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setMembers(null);
    setOffline(socket.readyState !== WebSocket.OPEN);
    function receive(event: MessageEvent) {
      try {
        const data = JSON.parse(event.data);
        if (data.type !== "room_members" || String(data.roomId) !== String(roomId)) return;
        if (Array.isArray(data.members)) {
          const list: RoomMember[] = data.members;
          setMembers(list);
        }
      } catch { /* Ignore unrelated socket traffic. */ }
    }
    function disconnect() { setOffline(true); setMembers(null); }
    socket.addEventListener("message", receive);
    socket.addEventListener("close", disconnect);
    if (socket.readyState === WebSocket.OPEN)
      socket.send(JSON.stringify({type: "get_members", roomId}));
    const timeout = window.setTimeout(() => setMembers(current => {
      if (!current) return [];
      return current;
    }), 10000);
    return () => {
      window.clearTimeout(timeout);
      socket.removeEventListener("message", receive);
      socket.removeEventListener("close", disconnect);
    };
  }, [socket, roomId]);

  useEffect(() => {
    if (!open) return;
    function outside(e: PointerEvent) {
      if (!panel.current?.contains(e.target as Node)) setOpen(false);
    }
    function escape(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);

  if (hidden) return null;
  return (
    <div ref={panel} className="fixed right-4 top-20 z-30 flex flex-col items-end gap-2 text-sm">
      <button type="button" aria-expanded={open} title="People in this room"
        aria-label={members?.length ? members.length + (members.length === 1 ? " person in this room" : " people in this room") : "Room members"}
        onClick={() => setOpen(value => !value)}
        className="flex items-center gap-2 rounded-xl bg-black px-3 py-2.5 font-semibold text-white shadow-lg hover:bg-gray-700">
        <Users size={20} aria-hidden />
        <span aria-live="polite">{members?.length || (offline || members ? "–" : "…")}</span>
      </button>
      {open && (
        <div className="w-80 max-w-[85vw] max-h-[70vh] overflow-y-auto rounded-2xl border border-gray-200 bg-white p-3 text-gray-900 shadow-xl">
          <h2 className="px-1 pb-2 font-semibold">People in this room</h2>
          {members?.length ? (
            <ul className="max-h-[45vh] overflow-y-auto">
              {members.map((member, i) => (
                <li key={i} className="flex items-center gap-2 border-t border-gray-100 px-1 py-2">
                  <span className="h-2 w-2 shrink-0 rounded-full bg-emerald-500" />
                  <span className="min-w-0 flex-1 break-all">{member.username}{member.self && " (You)"}
                    {member.host && <span className="block text-xs font-semibold text-blue-700">Host</span>}
                  </span>
                </li>
              ))}
            </ul>
          ) : <p className="px-1 text-gray-600">{offline ? "Disconnected" : members ? "Member list unavailable" : "Loading people…"}</p>}
        </div>
      )}
    </div>
  );
}
