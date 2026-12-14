import type { Server } from "node:http";
import { WebSocket, WebSocketServer } from "ws";
import { signal } from "../shared/protocol.js";
import { database, type Database, type Event } from "./database.js";
import { identify, sameOrigin } from "./credentials.js";
import { address, allowed } from "./limits.js";

type Session = NonNullable<Awaited<ReturnType<typeof identify>>>;

// Each server owns only its sockets. One change stream fans Mongo inserts out
// to the addressed sockets, including clients connected to another instance.
export function attachLive(
  server: Server,
  getDb = database,
  heartbeatMs = 30000,
) {
  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: 65536,
    perMessageDeflate: false,
  });
  const users = new Map<string, Map<WebSocket, Session>>();
  const waiting = new Set<WebSocket>();
  let starting: Promise<void> | undefined;
  let stream: ReturnType<Database["events"]["watch"]> | undefined;
  let heartbeat: NodeJS.Timeout | undefined;

  function deliver(event: Event) {
    if (event.expiresAt.getTime() < Date.now()) return;
    const targets = users.get(
      "delivery" in event ? event.delivery.to : event.revoke,
    );
    if (!targets) return;
    for (const [ws, user] of targets) {
      if ("revoke" in event) {
        if (user.version <= event.version) ws.close(4001, "Session revoked");
      } else if (ws.bufferedAmount > 262144) ws.close(1013, "Slow connection");
      else if (ws.readyState === WebSocket.OPEN)
        ws.send(JSON.stringify(event.delivery));
    }
  }

  async function begin(db: Database) {
    const watch = db.events.watch([{ $match: { operationType: "insert" } }], {
      maxAwaitTimeMS: 500,
    });
    stream = watch;
    // Wait until Mongo has opened its cursor before reporting a ready socket.
    await watch.tryNext();
    async function consume() {
      for await (const change of watch) {
        if (change.operationType === "insert") deliver(change.fullDocument);
      }
    }
    void consume()
      .catch(() => {
        if (stream === watch) console.warn("Signaling interrupted");
      })
      .finally(() => {
        if (stream === watch) {
          stop();
          for (const ws of wss.clients) ws.close(1012, "Reconnect");
        }
      });
    heartbeat = setInterval(async () => {
      try {
        const names = [...users.keys()];
        const accounts = await db.accounts
          .find({ _id: { $in: names } }, { projection: { version: 1 } })
          .toArray();
        const versions = new Map(accounts.map((a) => [a._id, a.version]));
        for (const name of names) {
          const sockets = users.get(name);
          if (!sockets) continue;
          for (const [ws, user] of sockets) {
            if (waiting.has(ws)) {
              ws.terminate();
              continue;
            }
            if (
              !versions.has(name) ||
              (versions.get(name) ?? 0) > user.version ||
              Date.now() >= user.expires
            ) {
              ws.close(4001);
              continue;
            }
            waiting.add(ws);

            ws.ping();
          }
        }
      } catch {
        for (const ws of wss.clients) ws.close(1012);
      }
    }, heartbeatMs);
    heartbeat.unref();
  }
  function stop() {
    clearInterval(heartbeat);
    const previous = stream;
    stream = undefined;
    starting = undefined;
    void previous?.close().catch(() => {});
  }
  function register(ws: WebSocket, user: Session, db: Database) {
    const sockets = users.get(user.username) ?? new Map<WebSocket, Session>();
    users.set(user.username, sockets);
    sockets.set(ws, user);
    ws.on("error", () => ws.terminate());
    ws.on("pong", () => waiting.delete(ws));
    ws.once("close", () => {
      waiting.delete(ws);
      sockets.delete(ws);
      if (!sockets.size) users.delete(user.username);
      if (!users.size) stop();
    });
    let pending = 0;
    ws.on("message", async (raw, binary) => {
      if (binary || pending >= 12 || Date.now() >= user.expires) {
        ws.close(1008);
        return;
      }
      let value: unknown;
      try {
        value = JSON.parse(raw.toString());
      } catch {
        ws.close(1007);
        return;
      }
      const check = signal.safeParse(value);
      if (!check.success || check.data.to === user.username) {
        ws.close(1008);
        return;
      }
      pending++;
      try {
        if (!(await allowed(db, "signal:" + user.username, 90))) {
          ws.close(4008, "Slow down");
          return;
        }
        if (ws.readyState !== WebSocket.OPEN) return;
        await db.events.insertOne({
          delivery: { ...check.data, from: user.username },
          expiresAt: new Date(Date.now() + 60000),
        });
      } catch {
        ws.close(1012);
      } finally {
        pending--;
      }
    });
    ws.send(JSON.stringify({ ready: user.username }));
  }

  server.on("upgrade", (req, socket, head) => {
    if (req.url !== "/api/live") {
      socket.destroy();
      return;
    }
    socket.on("error", () => socket.destroy());
    const refuse = (status: string) =>
      socket.end("HTTP/1.1 " + status + "\r\nConnection: close\r\n\r\n");
    async function upgrade() {
      if (!sameOrigin(req)) return refuse("403 Forbidden");
      const db = await getDb();
      if (!(await allowed(db, "connect:" + address(req), 600)))
        return refuse("429 Too Many Requests");
      const user = await identify(db, req);
      if (!user) return refuse("401 Unauthorized");
      await (starting ??= begin(db).catch((error) => {
        stop();
        throw error;
      }));
      if (socket.destroyed) return;
      wss.handleUpgrade(req, socket, head, (ws) => register(ws, user, db));
    }
    void upgrade().catch(() => refuse("503 Service Unavailable"));
  });
  server.on("close", stop);
  return wss;
}
