import { randomBytes } from "node:crypto";
import { createServer } from "node:http";
import { once } from "node:events";
import { WebSocket } from "ws";
import { auth } from "../server/auth.js";
import { attachLive } from "../server/live.js";
import { connect } from "../server/database.js";
import { testMongo } from "./mongo.js";

export async function harness(heartbeatMs?: number) {
  process.env.JWT_SECRET = randomBytes(32).toString("hex");
  delete process.env.TLS_CERT;
  delete process.env.VERCEL;
  const mongo = await testMongo();
  async function instance() {
    const db = await connect(mongo.uri);
    const getDb = async () => db;
    const server = createServer(auth(getDb));
    const live = attachLive(server, getDb, heartbeatMs);
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const addr = server.address();
    if (!addr || typeof addr === "string") throw new Error("No test port");
    const origin = "http://127.0.0.1:" + addr.port;
    async function request(input?: unknown, cookie = "", source = origin) {
      const res = await fetch(origin + "/api/auth", {
        method: input ? "POST" : "GET",
        headers: { "Content-Type": "application/json", cookie, origin: source },
        body: JSON.stringify(input),
      });
      const body = await res.json();
      return {
        status: res.status,
        body,
        cookie: res.headers.get("set-cookie")?.split(";")[0] ?? "",
        headers: res.headers,
      };
    }
    function socket(cookie: string) {
      return new WebSocket(origin.replace("http", "ws") + "/api/live", {
        headers: { cookie, origin },
        handshakeTimeout: 15000,
      });
    }
    async function open(cookie: string) {
      const ws = socket(cookie);
      const [frame] = await once(ws, "message", {
        signal: AbortSignal.timeout(20000),
      });
      if (!JSON.parse(frame.toString()).ready)
        throw new Error("Missing ready frame");
      return ws;
    }
    async function close() {
      for (const ws of live.clients) ws.terminate();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await db.close();
    }
    return { db, request, socket, open, close };
  }
  const a = await instance();
  const b = await instance();
  return {
    a,
    b,
    close: async () => {
      await Promise.all([a.close(), b.close()]);
      await mongo.close();
    },
  };
}
