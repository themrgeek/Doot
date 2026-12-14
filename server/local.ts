import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { createServer as https } from "node:https";
import { resolve } from "node:path";
import express from "express";
import { secret } from "./credentials.js";
import { auth } from "./auth.js";
import { attachLive } from "./live.js";
import { database } from "./database.js";

export async function startLocal(dev = false) {
  const { HOST = "127.0.0.1", PORT = "3000", TLS_CERT, TLS_KEY } = process.env;
  secret();
  if (Boolean(TLS_CERT) !== Boolean(TLS_KEY))
    throw new Error("Set both TLS paths");
  if (!TLS_CERT && !["127.0.0.1", "localhost", "::1"].includes(HOST))
    throw new Error("Use HTTPS for LAN access. See README.md.");
  const app = express();
  app.disable("x-powered-by");
  const accounts = auth();
  app.use((req, res, next) =>
    req.path === "/api/auth" ? accounts(req, res, next) : next(),
  );
  app.use("/api", (_req, res) => res.sendStatus(404));
  let vite: import("vite").ViteDevServer | undefined;
  if (dev) {
    const { createServer: createVite } = await import("vite");
    // tsx already loads TypeScript. Avoid Vite's temporary config bundle,
    // whose deletion makes Node's --watch restart on every startup.
    const { default: clientConfig } = await import("../client/vite.config.js");
    vite = await createVite({
      ...clientConfig,
      configFile: false,
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
        fs: {
          allow: [
            resolve("client"),
            resolve("shared"),
            resolve("node_modules"),
          ],
        },
      },
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static("client/dist"));
    app.get(["/app", "/chat"], (_req, res) =>
      res.sendFile(resolve("client/dist/index.html")),
    );
  }
  const server =
    TLS_CERT && TLS_KEY
      ? https({ cert: readFileSync(TLS_CERT), key: readFileSync(TLS_KEY) }, app)
      : createServer(app);
  const db = await database();
  const live = attachLive(server);
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(Number(PORT), HOST, () => resolve());
  });
  const address = server.address();
  console.log(
    "Doot listening on " +
      (TLS_CERT ? "https" : "http") +
      "://" +
      HOST +
      ":" +
      (address && typeof address !== "string" ? address.port : PORT),
  );
  return async () => {
    for (const socket of live.clients) socket.terminate();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await vite?.close();
    await db.close();
  };
}
