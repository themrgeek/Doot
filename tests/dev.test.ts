import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import { expect, it } from "vitest";
import { testMongo } from "./mongo.js";

it("keeps the watched development server alive after Vite loads", async () => {
  const db = await testMongo();
  // Exercise the watcher itself. Calling startLocal directly misses restart loops.
  const child = spawn(
    process.execPath,
    ["--watch", "--import", "tsx", "server/start.ts", "--dev"],
    {
      env: {
        ...process.env,
        NODE_ENV: "development",
        PORT: "0",
        HOST: "127.0.0.1",
        TLS_CERT: "",
        TLS_KEY: "",
        MONGODB_URI: db.uri,
        JWT_SECRET: randomBytes(32).toString("hex"),
      },
    },
  );
  let output = "";
  child.stdout.on("data", (chunk) => {
    output += chunk;
  });
  child.stderr.on("data", (chunk) => {
    output += chunk;
  });
  try {
    const origin = /Doot listening on (http:\/\/127\.0\.0\.1:\d+)\s/;
    await expect.poll(() => output, { timeout: 20000 }).toMatch(origin);
    const url = origin.exec(output)![1]!;
    expect((await fetch(url + "/src/main.tsx")).ok).toBe(true);
    await delay(1200);
    expect(await (await fetch(url + "/api/auth")).json()).toEqual({
      username: null,
    });
    expect(output).not.toMatch(/Restarting|Change detected|already in use/);
    expect(output.match(/Doot listening/g)).toHaveLength(1);
  } finally {
    if (child.exitCode === null && child.signalCode === null) {
      const exit = once(child, "exit");
      child.kill("SIGTERM");
      await exit;
    }
    await db.close();
  }
}, 180000);
