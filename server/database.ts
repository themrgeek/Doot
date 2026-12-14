import { secret } from "./credentials.js";
import { MongoClient } from "mongodb";
import type { Delivery } from "../shared/protocol.js";

export interface Account {
  _id: string;
  passwordHash: string;
  recoveryHash: string;
  version: number;
}
interface Counter {
  _id: string;
  hits: number;
  expiresAt: Date;
}
export type Event = { expiresAt: Date } & (
  { delivery: Delivery } | { revoke: string; version: number }
);

export async function connect(uri: string) {
  const client = new MongoClient(uri, {
    maxPoolSize: 10,
    maxIdleTimeMS: 60000,
    serverSelectionTimeoutMS: 5000,
    waitQueueTimeoutMS: 10000,
  });
  const db = client.db();
  const accounts = db.collection<Account>("doot_accounts");
  const limits = db.collection<Counter>("doot_limits");
  const events = db.collection<Event>("doot_signals");
  try {
    await Promise.all([
      accounts.createIndex({ recoveryHash: 1 }, { unique: true }),
      limits.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
      events.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    ]);
    return { accounts, limits, events, close: () => client.close() };
  } catch (error) {
    await client.close();
    throw error;
  }
}
export type Database = Awaited<ReturnType<typeof connect>>;

// Concurrent cold requests share one connection attempt. A failed attempt can retry.
let pending: Promise<Database> | undefined;
export function database() {
  secret();
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error("Set MONGODB_URI");
  return (pending ??= connect(uri).catch((error) => {
    pending = undefined;
    throw error;
  }));
}
