const local = process.env.NODE_ENV === "development";
export const HTTP_Backend = process.env.NEXT_PUBLIC_HTTP_BACKEND?.replace(/\/$/, "") ||
  (local ? "http://localhost:3002" : "/api");
export const WS_URL = process.env.NEXT_PUBLIC_WS_URL ||
  (local ? "ws://localhost:8081" : HTTP_Backend.startsWith("https://")
    ? HTTP_Backend.replace(/^https:/, "wss:") + "/ws"
    : typeof window === "undefined" ? "" : "wss://" + window.location.host + "/ws");
