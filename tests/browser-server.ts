import { randomBytes } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdtempSync, unlinkSync, rmdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { testMongo } from "./mongo.js";
import { startLocal } from "../server/local.js";

// Exercise the LAN HTTPS, Secure cookie and wss paths with a throwaway cert.
// Own the replica in Playwright's parent process so shutdown runs in order.
export default async function setup() {
  const directory = mkdtempSync(join(tmpdir(), "doot-test-"));
  const cert = join(directory, "cert.pem");
  const key = join(directory, "key.pem");
  execFileSync(
    "openssl",
    [
      "req",
      "-x509",
      "-newkey",
      "rsa:2048",
      "-nodes",
      "-days",
      "1",
      "-subj",
      "/CN=localhost",
      "-keyout",
      key,
      "-out",
      cert,
    ],
    { stdio: "ignore" },
  );
  const db = await testMongo();
  process.env.MONGODB_URI = db.uri;
  process.env.JWT_SECRET = randomBytes(32).toString("hex");
  process.env.PORT = "48231";
  process.env.HOST = "127.0.0.1";
  process.env.TLS_CERT = cert;
  process.env.TLS_KEY = key;
  delete process.env.VERCEL;
  const cleanup = async () => {
    await db.close();
    unlinkSync(cert);
    unlinkSync(key);
    rmdirSync(directory);
  };
  try {
    const stop = await startLocal(process.env.DOOT_DEV_TEST === "1");
    return async () => {
      await stop();
      await cleanup();
    };
  } catch (error) {
    await cleanup();
    throw error;
  }
}
