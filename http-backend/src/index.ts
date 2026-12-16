import express from "express";

import pkg from "@prisma/client";
const { PrismaClient } = pkg;

const prismaClient = new PrismaClient();


import { Request, Response } from 'express';
import jwt from "jsonwebtoken";
import bcrypt from "bcrypt";
import { middleware } from "./middleware";
import cors from 'cors';

import { z } from "zod";

export const CreateUserSchema = z.object({
    username: z.string().min(3).max(20),
    password: z.string(),
    name: z.string()
})

export const SigninSchema = z.object({
    username: z.string().min(3).max(20),
    password: z.string(),
})

export const CreateRoomSchema = z.object({
    name: z.string().min(3).max(20),
})


const app = express();

app.use(cors({origin: process.env.VERCEL ? ['https://codesketch-live.vercel.app', 'https://code-sketch-wine.vercel.app'] : true}));


declare global {
    namespace Express {
      interface Request {
        userId?: string | null;
      }
    }
}

app.use(express.json());



import dotenv from 'dotenv';
dotenv.config({ path: './config.env' });

const JWT_SECRET = process.env.JWT_SECRET || '';
app.get('/', (_req,res) => {res.json({service:'CodeSketch', websocket:'/ws',configured:Boolean(JWT_SECRET && process.env.DATABASE_URL),compiler:Boolean(process.env.JDOODLE_CLIENT_ID && process.env.JDOODLE_CLIENT_SECRET)});});
app.use((_req,res,next) => {
  if (!JWT_SECRET || !process.env.DATABASE_URL) {res.status(503).json({message:'Backend configuration incomplete'});return;}
  next();
});


app.post('/signup', async (req, res) => {
    const parsedData = CreateUserSchema.safeParse(req.body);

    if (!parsedData.success) {
        console.log(parsedData.error);
        res.status(400).json({
            msg: "Incorrect Inputs"
        });
        return;
    }

    const hashPassword = await bcrypt.hash(parsedData.data.password, 10);
    try {
        const user = await prismaClient.user.create({
            data: { 
                name: parsedData.data.name,
                email: parsedData.data.username,
                password: hashPassword
            }
        });
        res.status(201).send("Sign up Success"); // Send success status
    } catch (e) {
        res.status(411).json({
            msg: "User already exists with this email"
        });
        console.log(e);
    }
});


app.post('/signin', async (req, res) => {
    const parsedData = SigninSchema.safeParse(req.body);
    if (!parsedData.success) {
        console.log('Invalid input:', parsedData.error);
        res.status(410).json({ msg: "Incorrect Inputs" });
        return;
    }

    try {
        const user = await prismaClient.user.findFirst({
            where: { email: parsedData.data.username },
        });

        if (!user || !user.password) {
            console.log('User not found');
            res.status(411).json({ msg: "Invalid email or password" });
            return;
        }

        const matchPassword = await bcrypt.compare(parsedData.data.password, user?.password);
        if (!matchPassword) {
            console.log('Password mismatch');
            res.status(410).json({ msg: "Incorrect Password" });
            return;
        }

        const userid = user.id;
        const token = jwt.sign({ userid }, JWT_SECRET, { expiresIn: "12h" });

        
        res.status(200).json({ token });
    } catch (e) {
        console.log('Error during signin:', e);
        res.status(411).json({ msg: "User not found" });
    }
});


app.post('/room', middleware, async (req: Request,res: Response): Promise<void> => {
    const parsedData = CreateRoomSchema.safeParse(req.body);

    if (!parsedData.success) {
        res.json({
            msg: "Incorrect Inputs"
        });
        return;
    }
    const userId = req.userId;

    if (!userId) {
        res.status(404).json({msg: "User not Signed in"});
        return;
    }

    try{
        const room = await prismaClient.room.create({
            data: {
                slug: parsedData.data.name,
                adminId: userId
            }
        })
        res.status(200).json({
            roomId: room.id
        })
    } catch(e) {
        res.status(409).json({msg: "Room already exists"})
    }
})

app.get('/chats/:roomId', async (req,res) => {
    const roomId = Number(req.params.roomId);
    
    try {
        const messages = await prismaClient.chat.findMany({
            where: {
                roomId: roomId
            },
            orderBy: {
                id: "desc"
            },
            take: 50
        });

        res.json({
            messages
        })
    } catch (e) {
        res.status(411).json({msg: "Room doesn't exist"})
    }
})

app.get('/room/:slug', async (req,res) => {
    const slug = req.params.slug;
    const room = await prismaClient.room.findFirst({
        where: {
            slug
        }
    })

    res.json({
        room
    })
})

app.post('/clear', middleware, async (req,res) => {
  const roomId = Number(req.body?.roomId ?? req.body?.data?.roomId);
  if (!Number.isSafeInteger(roomId)) {res.sendStatus(400);return;}
  try {
    const room = await prismaClient.room.findUnique({where:{id:roomId}});
    if (!room || room.adminId !== req.userId) {res.sendStatus(403);return;}
    await prismaClient.chat.deleteMany({where:{roomId}});
    res.json({msg:'Cleared Canvas'});
  } catch {res.sendStatus(500);}
});
// CodeSketch JDoodle integration
const runtimes = new Map([
  ["javascript", ["nodejs", "5"]],
  ["cpp", ["cpp17", "2"]],
  ["python", ["python3", "5"]]
]);
let runTimes: number[] = [];
app.post("/execute-code", middleware, async (req: Request, res: Response): Promise<void> => {
  const {language, code, stdin = ""} = req.body || {};
  const runtime = runtimes.get(language);
  if (!runtime || typeof code !== "string" || !code.trim() || code.length > 50000 ||
      typeof stdin !== "string" || stdin.length > 10000) {
    res.status(400).json({message:"Check language, code and input size."});
    return;
  }
  const {JDOODLE_CLIENT_ID:clientId, JDOODLE_CLIENT_SECRET:clientSecret} = process.env;
  if (!clientId || !clientSecret || !process.env.JWT_SECRET) {
    res.status(503).json({message:"Check the HTTP backend configuration."});
    return;
  }
  const now = Date.now();
  runTimes = runTimes.filter(t => now-t < 60000);
  if (runTimes.length >= 12) {
    res.status(429).json({message:"Server busy. Try again in a minute."});
    return;
  }
  runTimes.push(now);
  try {
    const response = await fetch("https://api.jdoodle.com/v1/execute", {
      method:"POST", headers:{"Content-Type":"application/json"},
      signal:AbortSignal.timeout(30000),
      body:JSON.stringify({clientId,clientSecret,script:code,stdin,language:runtime[0],versionIndex:runtime[1]})
    });
    const data = await response.json().catch(() => null);
    const status = response.ok ? Number(data?.statusCode ?? 200) : response.status;
    if (status !== 200 || typeof data?.output !== "string") {
      const message = status === 429 ? "JDoodle quota reached. Check daily credits." :
        [401,403].includes(status) ? "Check JDoodle credentials on the server." : "JDoodle could not execute the program.";
      res.status(status === 429 ? 429 : 502).json({message});
      return;
    }
    res.json({output:data.output});
  } catch {
    res.status(502).json({message:"JDoodle timed out or could not be reached."});
  }
});

// Use one HTTP server for Express and WebSocket upgrades on Vercel.
import { createServer } from 'node:http';
import { WebSocketServer, WebSocket } from 'ws';
const server = createServer(app);
const sockets = new WebSocketServer({server, path:'/ws', maxPayload: 256 * 1024});
type Member = {hostId: string; room: string; userId: string; username: string};
const peers = new Map<WebSocket, Member>();

type Access = {all: boolean; exceptions: Set<string>};
const permissions = new Map<string, Access>();

function canEdit(member: Member) {
  if (member.userId === member.hostId) return true;
  const rule = permissions.get(member.room);
  return rule ? rule.all !== rule.exceptions.has(member.userId) : false;
}

function updateAccess(actor: Member, action: string, target: unknown) {
  if (actor.userId !== actor.hostId) return;
  const room = actor.room;
  if (action === 'all' || action === 'host') {
    permissions.set(room, {all: action === 'all', exceptions: new Set<string>()});
  } else {
    if (action !== 'grant' && action !== 'revoke') return;
    if (typeof target !== 'string' || target === actor.hostId) return;
    if (!Array.from(peers.values()).some(p => p.room === room && p.userId === target)) return;
    const rule = permissions.get(room) ?? {all:false, exceptions:new Set<string>()};
    if ((action === 'grant') === rule.all) rule.exceptions.delete(target);
    else rule.exceptions.add(target);
    permissions.set(room, rule);
  }
  publishMembers(room);
}

function publishMembers(roomId: string, target?: WebSocket) {
  const members = new Map<string, Member>();
  for (const [peer, member] of peers) {
    if (member.room === roomId && peer.readyState === WebSocket.OPEN)
      members.set(member.userId, member);
  }
  for (const [peer, member] of peers) {
    if (target && peer !== target) continue;
    if (member.room !== roomId || peer.readyState !== WebSocket.OPEN) continue;
    peer.send(JSON.stringify({
      type: 'room_members', roomId,
      allowAll: permissions.get(roomId)?.all ?? false,
      members: Array.from(members, ([id, person]) => ({
        username: person.username, self: id === member.userId,
        host: id === member.hostId, canEdit: canEdit(person),
        id: member.userId === member.hostId ? id : undefined
      }))
    }));
  }
}

function removePeer(socket: WebSocket) {
  const member = peers.get(socket);
  if (!member || !peers.delete(socket)) return;
  if (!Array.from(peers.values()).some(p => p.room === member.room)) {
    permissions.delete(member.room);
  } else publishMembers(member.room);
}
sockets.on('connection', (socket, request) => {
  let userId: string;
  try {
    if (!JWT_SECRET || !process.env.DATABASE_URL) return socket.close(1011);
    const token = new URL(request.url || '/', 'https://localhost').searchParams.get('token');
    const claims = jwt.verify(token || '', JWT_SECRET);
    if (typeof claims === 'string' || typeof claims.userid !== 'string') return socket.close(1008);
    userId = claims.userid;
  } catch { return socket.close(1008); }
  socket.on('close', () => removePeer(socket));
  socket.on('error', () => removePeer(socket));
  let pending = Promise.resolve();
  socket.on('message', raw => {
    pending = pending.then(async () => {
      const event = JSON.parse(raw.toString());
      const {type,roomId} = event;
      const id = Number(roomId);
      if (!Number.isSafeInteger(id) || id < 1 || socket.readyState !== WebSocket.OPEN) return;
      if (type === 'join_room') {
        const room = await prismaClient.room.findUnique({where:{id},select:{id:true,adminId:true}});
        const user = await prismaClient.user.findUnique({where:{id:userId},select:{email:true,name:true}});
        if (!room || !user) { socket.close(1008); return; }
        if (socket.readyState !== WebSocket.OPEN) return;
        const username = user.email.includes('@') ? user.name : user.email;
        if (peers.get(socket)?.room !== String(id)) removePeer(socket);
        peers.set(socket,{room:String(id), userId, username, hostId:room.adminId});
        publishMembers(String(id));
        return;
      }
      const actor = peers.get(socket);
      if (!actor || actor.room !== String(id)) return;
      if (type === 'set_access') {
        updateAccess(actor, event.action, event.target);
        return;
      }
      if ((type === 'chat' || type === 'code_change') && !canEdit(actor)) return;
      if (type === 'leave_room') { removePeer(socket); return; }
      if (type === 'get_members') { publishMembers(String(id), socket); return; }
      if (!['chat','messages','code_change','offer','answer','ice-candidate'].includes(type)) return;
      if (type === 'chat') {
        if (typeof event.message !== 'string') return;
        const data = JSON.parse(event.message);
        if (!data.shape && !Array.isArray(data.shapes)) return;
        await prismaClient.chat.create({data:{roomId:id,userId,message:event.message}});
      }
      for (const [peer, room] of peers) {
        if (room.room !== String(id) || peer.readyState !== WebSocket.OPEN) continue;
        if (peer === socket && type !== 'chat' && type !== 'messages') continue;
        const payload = type === 'messages' ? {...event,status:peer===socket?'sent':'received',username:peer===socket?'me':event.username} : event;
        peer.send(JSON.stringify(payload));
      }
    }).catch(() => { if (socket.readyState === WebSocket.OPEN) socket.close(1011); });
  });
});
export default server;
if (!process.env.VERCEL) server.listen(Number(process.env.PORT || 3002));
