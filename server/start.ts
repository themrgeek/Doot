import { startLocal } from "./local.js";

const dev = process.argv.includes("--dev");
const uri = process.env.MONGODB_URI;
const localOnly = ["127.0.0.1", "localhost", "::1"].includes(
  process.env.HOST ?? "127.0.0.1",
);
let stopDatabase: (() => Promise<boolean>) | undefined;
if (!uri || uri.includes("<db_password>")) {
  if (!dev || !localOnly) {
    throw new Error("Set MONGODB_URI with a real database password in .env.");
  }
  const { startDevDatabase } = await import("./dev-database.js");
  stopDatabase = await startDevDatabase();
}

try {
  const stopServer = await startLocal(dev);
  if (stopDatabase) {
    const shutdown = async () => {
      await stopServer();
      await stopDatabase?.();
    };
    process.once("SIGTERM", shutdown);
    process.once("SIGINT", shutdown);
  }
} catch (error) {
  await stopDatabase?.();
  throw error;
}
