import type { IncomingMessage } from "node:http";
import { secret } from "./credentials.js";
import { createHmac } from "node:crypto";
import type { Database } from "./database.js";

export function address(req: IncomingMessage) {
  return process.env.VERCEL
    ? String(
        req.headers["x-vercel-forwarded-for"] ??
          req.headers["x-forwarded-for"] ??
          "unknown",
      )
    : (req.socket.remoteAddress ?? "unknown");
}

// A new minute gets a new id even when Mongo's TTL cleanup runs late.
export async function allowed(db: Database, bucket: string, max: number) {
  const minute = Math.floor(Date.now() / 60000);
  const _id = createHmac("sha256", secret())
    .update(minute + ":" + bucket)
    .digest("hex");
  const counter = await db.limits.findOneAndUpdate(
    { _id },
    {
      $inc: { hits: 1 },
      $setOnInsert: { expiresAt: new Date((minute + 2) * 60000) },
    },
    { upsert: true, returnDocument: "after" },
  );
  return !!counter && counter.hits <= max;
}
