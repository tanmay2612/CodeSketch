# CodeSketch

CodeSketch is a real-time collaboration workspace for pair programming, debugging, and sketching ideas. Create a room and share its name with a teammate to edit code, draw on a shared whiteboard, and talk over text or voice in the same browser tab.

[Open the live demo](https://codesketch-live.vercel.app/))

## Features

- **Collaborative code editor** — Edit JavaScript, Python, or C++ in Monaco with syntax highlighting and live updates between room members.
- **Code execution** — Run snippets from the editor and view the output. The HTTP backend sends execution requests to a Piston-compatible API.
- **Shared whiteboard** — Sketch ideas on a canvas that syncs drawing updates across the room.
- **Text and voice chat** — Exchange messages in the room or use WebRTC voice chat with microphone permission.
- **Room-based access** — Sign up or sign in, then create a room or join one by name.

## Project structure

| Directory | Responsibility | Stack |
| --- | --- | --- |
| [`frontend/`](./frontend/) | Room interface, code editor, whiteboard, and text and voice chat | Next.js, React, TypeScript, Tailwind CSS, Monaco Editor, WebRTC |
| [`http-backend/`](./http-backend/) | Authentication, room creation and lookup, stored canvas data, and code execution proxy | Node.js, Express, Prisma, PostgreSQL, JWT, bcrypt |
| [`websocket-backend/`](./websocket-backend/) | Room-scoped drawing, editor updates, text chat, and voice signaling | Node.js, TypeScript, native WebSockets via `ws`, Prisma |

The browser uses HTTP to sign in and look up rooms. It opens a WebSocket with the JWT to exchange room updates and WebRTC signaling. Voice media travels over WebRTC between browsers. The backends share a PostgreSQL database.

## Run locally

Use Node.js 22, npm, and a running PostgreSQL instance with an empty database for CodeSketch. Unzip the project and run the steps below from its root.

### 1. Configure both backends

Create a `config.env` file inside **each** backend directory. Use the same database URL and JWT secret in both files.

```dotenv
DATABASE_URL=postgresql://postgres:YOUR_PASSWORD@localhost:5432/codesketch
JWT_SECRET=replace_with_the_same_random_secret_in_both_backends
```

The HTTP API defaults to port `3002` and the WebSocket server to `8080`. Set `PORT` in the relevant `config.env` file to change either one.

To configure code execution, set `PISTON_API_URL` in `http-backend/config.env` to a Piston-compatible execution endpoint. The default is `https://emkc.org/api/v2/piston/execute`. Set `PISTON_API_TOKEN` if your provider requires credentials.

### 2. Apply the database migration and start the HTTP API

```bash
cd http-backend
npm install
node --env-file=config.env ./node_modules/prisma/build/index.js migrate deploy
npm run dev
```

The migration creates the tables used by both backends. Apply it once from `http-backend/`.

### 3. Start the WebSocket server

In a second terminal, from the project root:

```bash
cd websocket-backend
npm install
npm run dev
```

### 4. Start the frontend

In a third terminal, from the project root:

```bash
cd frontend
npm ci
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). If you changed the backend ports or are connecting to hosted services, create `frontend/.env.local` and set the corresponding URLs before starting the frontend.

```dotenv
NEXT_PUBLIC_HTTP_BACKEND=http://localhost:3002
NEXT_PUBLIC_WS_URL=ws://localhost:8080
```

For a hosted frontend served over HTTPS, use an HTTPS API URL and a `wss://` WebSocket URL.

## Try a collaboration session

1. Sign up or sign in and create a room.
2. Open a second browser profile, sign in with another account, and join using the same room name.
3. Edit code, draw on the whiteboard, and send a message to see updates across both sessions.
4. To try voice, join the call in both sessions and allow microphone access. To try execution, select a language and run a snippet with the configured Piston provider.
