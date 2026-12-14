import { MongoMemoryReplSet } from "mongodb-memory-server-core";

// Isolated replica set. Never use credentials from the developer's .env.
export async function testMongo() {
  const replica = await MongoMemoryReplSet.create({
    binary: { version: "8.0.16" },
    replSet: { count: 1, storageEngine: "wiredTiger" },
  });
  return { uri: replica.getUri("doot_test"), close: () => replica.stop() };
}
