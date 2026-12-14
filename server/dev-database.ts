import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { MongoClient, MongoServerError } from "mongodb";
import { MongoMemoryServer } from "mongodb-memory-server-core";

// MongoDB stores the member address on disk. Never silently choose a different
// port on restart, even when another development server is already running.
export async function startDevDatabase(port = 27028) {
  const dbPath = resolve(".doot-data");
  await mkdir(dbPath, { recursive: true, mode: 0o700 });
  console.log(
    "MongoDB URI is missing or contains <db_password>. Starting local development MongoDB in .doot-data/ (separate from Atlas).",
  );
  const replSet = "dootDev";
  const server = await MongoMemoryServer.create({
    binary: { version: "8.0.16" },
    instance: {
      dbPath,
      port,
      portGeneration: false,
      ip: "127.0.0.1",
      replSet,
      storageEngine: "wiredTiger",
    },
  });
  const stop = () => server.stop({ doCleanup: false, force: false });
  const client = new MongoClient(server.getUri(), { directConnection: true });
  try {
    const admin = client.db("admin");
    try {
      await admin.command({ replSetGetConfig: 1 });
    } catch (error) {
      if (!(error instanceof MongoServerError && error.code === 94))
        throw error;
      await admin.command({
        replSetInitiate: {
          _id: replSet,
          members: [{ _id: 0, host: "127.0.0.1:" + port }],
        },
      });
    }
    process.env.MONGODB_URI =
      server.getUri("doot_dev") + "?replicaSet=" + replSet;
    return stop;
  } catch (error) {
    await stop();
    throw error;
  } finally {
    await client.close();
  }
}
