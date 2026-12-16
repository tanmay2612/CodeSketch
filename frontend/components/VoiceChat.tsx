import { useEffect, useRef, useState } from "react";
import { Mic, MicOff, Volume2, VolumeX } from "lucide-react";

type Peer = {
  pc: RTCPeerConnection;
  audio: HTMLAudioElement;
  queue: Promise<void>;
  pending: RTCIceCandidateInit[];
};

export function VoiceChat({ roomId, socket }: { roomId: string; socket: WebSocket }) {
  const controls = useRef({ join: () => {}, leave: () => {}, mute: () => {}, sound: () => {} });
  const [active, setActive] = useState(false);
  const [incoming, setIncoming] = useState(false);
  const [muted, setMuted] = useState(true);
  const [silent, setSilent] = useState(false);
  const [status, setStatus] = useState("Ready");
  const [level, setLevel] = useState(0);

  useEffect(() => {
    let id = "";
    let stream: MediaStream | undefined;
    let context: AudioContext | undefined;
    let frame = 0;
    let quiet = false;
    const peers = new Map<string, Peer>();
    const present = new Map<string, number>();
    function send(type: string, to = "", fields: object = {}) {
      if (id && socket.readyState === WebSocket.OPEN)
        socket.send(JSON.stringify({ type, roomId, from: id, to, voice: 2, ...fields }));
    }
    function refresh() {
      setIncoming(present.size > 0);
      if (!stream) return;
      const states = Array.from(peers.values(), p => p.pc.connectionState);
      const count = states.filter(s => s === "connected").length;
      setStatus(states.includes("failed") ? "Connection failed. Leave and retry." :
        count ? "Connected · " + (count + 1) + " in call" :
        states.length ? "Connecting…" : "Waiting for others to join");
    }
    function remove(key: string) {
      present.delete(key);
      const p = peers.get(key);
      peers.delete(key);
      if (p) {
        p.pc.close();
        p.audio.srcObject = null;
      }
      refresh();
    }
    function leave() {
      if (stream) send("offer", "", { action: "leave" });
      id = "";
      stream?.getTracks().forEach(t => t.stop());
      stream = undefined;
      cancelAnimationFrame(frame);
      void context?.close();
      context = undefined;
      for (const key of Array.from(peers.keys())) remove(key);
      quiet = false;
      setActive(false);
      setMuted(true);
      setSilent(false);
      setLevel(0);
      setStatus("Ready");
    }
    function play(audio: HTMLAudioElement) {
      void audio.play().catch(() => {
        if (audio.srcObject) setStatus("Playback blocked. Toggle sound to retry.");
      });
    }
    function create(key: string, local: MediaStream) {
      const pc = new RTCPeerConnection({ iceServers: [{ urls: "stun:stun.l.google.com:19302" }] });
      const audio = new Audio();
      audio.muted = quiet;
      const p: Peer = { pc, audio, queue: Promise.resolve(), pending: [] };
      peers.set(key, p);
      local.getTracks().forEach(t => pc.addTrack(t, local));
      pc.ontrack = e => {
        if (peers.get(key) !== p) return;
        audio.srcObject = e.streams[0] || new MediaStream([e.track]);
        play(audio);
      };
      pc.onconnectionstatechange = refresh;
      pc.onicecandidate = e => {
        if (e.candidate && peers.get(key) === p)
          send("ice-candidate", key, { candidate: e.candidate });
      };
      refresh();
      return p;
    }
    // The room relays offer, answer and ICE. Presence uses an offer envelope
    // without SDP so a listener never needs microphone access to see an invite.
    function receive(event: MessageEvent) {
      let d;
      try { d = JSON.parse(event.data); } catch { return; }
      if (!d || d.voice !== 2 || String(d.roomId) !== String(roomId) ||
          !["offer", "answer", "ice-candidate"].includes(d.type)) return;
      const key = d.from;
      if (typeof key !== "string" || !key || key === id || (d.to && d.to !== id)) return;
      if (d.action === "leave") return remove(key);
      const hello = d.action === "hello";
      if (hello) {
        present.set(key, Date.now());
        setIncoming(true);
      }
      if (!stream || !id) return;
      if (hello && !d.to) send("offer", key, { action: "hello" });
      // Only the lower session ID initiates, including simultaneous joins.
      if (hello && (peers.has(key) || id > key)) return;
      if (!hello && d.to !== id) return;
      const p = peers.get(key) || create(key, stream);
      const pc = p.pc;
      p.queue = p.queue.then(async () => {
        if (peers.get(key) !== p) return;
        if (hello) {
          await pc.setLocalDescription(await pc.createOffer());
          if (peers.get(key) === p) send("offer", key, { offer: pc.localDescription });
          return;
        }
        if (d.type === "ice-candidate") {
          if (!pc.remoteDescription) p.pending.push(d.candidate);
          else await pc.addIceCandidate(d.candidate);
          return;
        }
        const offer = d.type === "offer";
        if (offer ? id < key : pc.signalingState !== "have-local-offer") return;
        await pc.setRemoteDescription(offer ? d.offer : d.answer);
        if (offer) {
          await pc.setLocalDescription(await pc.createAnswer());
          if (peers.get(key) === p) send("answer", key, { answer: pc.localDescription });
        }
        for (const c of p.pending.splice(0)) await pc.addIceCandidate(c);
      }).catch(() => {
        if (peers.get(key) === p) setStatus("Call setup failed. Leave and retry.");
      });
    }
    async function join() {
      if (id) return;
      if (socket.readyState !== WebSocket.OPEN) {
        setStatus("Room disconnected. Reopen the room.");
        return;
      }
      const token = crypto.randomUUID();
      id = token;
      setActive(true);
      setStatus("Waiting for microphone permission…");
      try {
        const local = await navigator.mediaDevices.getUserMedia({ audio: true });
        if (id !== token) {
          local.getTracks().forEach(t => t.stop());
          return;
        }
        stream = local;
        local.getAudioTracks().forEach(t => {
          t.enabled = false;
          t.onended = () => { if (id === token) { leave(); setStatus("Microphone disconnected"); } };
        });
        refresh();
        send("offer", "", { action: "hello" });
      } catch (err) {
        if (id !== token) return;
        leave();
        setStatus(err instanceof Error && err.name === "NotAllowedError" ?
          "Allow microphone access and retry." : "Microphone unavailable. Check your device.");
      }
    }
    function mute() {
      if (!stream) return;
      const enabled = !stream.getAudioTracks()[0].enabled;
      stream.getAudioTracks().forEach(t => { t.enabled = enabled; });
      setMuted(!enabled);
      if (!context && enabled && window.AudioContext) {
        context = new AudioContext();
        const analyser = context.createAnalyser();
        analyser.fftSize = 256;
        context.createMediaStreamSource(stream).connect(analyser);
        const data = new Uint8Array(analyser.frequencyBinCount);
        const update = () => {
          analyser.getByteFrequencyData(data);
          setLevel(Math.round(data.reduce((a,b) => a+b,0) / data.length / 2.55));
          frame = requestAnimationFrame(update);
        };
        update();
      }
    }
    function sound() {
      quiet = !quiet;
      setSilent(quiet);
      peers.forEach(({ audio }) => {
        audio.muted = quiet;
        if (!quiet && audio.srcObject) play(audio);
      });
      refresh();
    }
    controls.current = { join, leave, mute, sound };
    function disconnect() {
      present.clear();
      leave();
      setIncoming(false);
      setStatus("Room disconnected. Reopen the room.");
    }
    const timer = window.setInterval(() => {
      if (stream) send("offer", "", { action: "hello" });
      present.forEach((last, key) => {
        if (Date.now() - last > 45000 && peers.get(key)?.pc.connectionState !== "connected") remove(key);
      });
    }, 5000);
    socket.addEventListener("message", receive);
    socket.addEventListener("close", disconnect);
    window.addEventListener("pagehide", leave);
    return () => {
      clearInterval(timer);
      socket.removeEventListener("message", receive);
      socket.removeEventListener("close", disconnect);
      window.removeEventListener("pagehide", leave);
      present.clear();
      leave();
      setIncoming(false);
    };
  }, [roomId, socket]);

  return (
    <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-30 bg-gray-800 text-white rounded-xl shadow-lg p-3 space-y-2 text-sm">
      <div className="flex items-center justify-center gap-2">
        {active && <>
          <button className="p-2 rounded-lg bg-gray-700" aria-label={muted ? "Unmute" : "Mute"} onClick={() => controls.current.mute()}>
            {muted ? <MicOff size={18}/> : <Mic size={18}/>}
          </button>
          <button className="p-2 rounded-lg bg-gray-700" aria-label={silent ? "Enable sound" : "Disable sound"} onClick={() => controls.current.sound()}>
            {silent ? <VolumeX size={18}/> : <Volume2 size={18}/>}
          </button>
        </>}
        <button className={"px-3 py-2 rounded-lg whitespace-nowrap " + (active ? "bg-red-600" : "bg-blue-600")}
          onClick={() => active ? controls.current.leave() : controls.current.join()}>
          {active ? "Leave Call" : incoming ? "Join Call" : "Start Call"}
        </button>
      </div>
      <div role="status">{!active && incoming && status === "Ready" ? "Voice call in progress" : status}</div>
      {active && (muted ? <div>Mic muted · Tap mic to speak</div> :
        <div className="h-1 bg-gray-700 rounded"><div className="h-full bg-green-500" style={{ width: level + "%" }}/></div>)}
    </div>
  );
}
