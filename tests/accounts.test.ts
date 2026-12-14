import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { afterAll, beforeAll, expect, it } from "vitest";
import { harness } from "./harness.js";

let servers: Awaited<ReturnType<typeof harness>>;
beforeAll(async () => {
  servers = await harness(250);
});
afterAll(async () => {
  await servers?.close();
});
const password = "test only password";
const signup = {
  action: "signup",
  username: "ALIce",
  password,
  confirm_password: password,
};
const login = { action: "login", username: "alice", password };

it("rejects invalid inputs, foreign origins, mismatches and duplicate accounts", async () => {
  const { a, b } = servers;
  expect((await a.request({ ...signup, username: "!" })).status).toBe(400);
  expect(
    (await a.request({ ...signup, confirm_password: "wrong" })).status,
  ).toBe(400);
  expect((await a.request(signup, "", "https://example.org")).status).toBe(403);
  const results = await Promise.all([
    a.request({ ...signup, username: "DuPlicate" }),
    b.request({ ...signup, username: "duplicate" }),
  ]);
  expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
  const created = results.find((r) => r.status === 201)!;
  expect(created.body.recoveryKey).toMatch(/^[0-9a-f]{64}$/);
  expect(created.headers.get("cache-control")).toContain("no-store");
  const record = await b.db.accounts.findOne({ _id: "duplicate" });
  expect(record?.passwordHash).toContain("$argon2id$");
  expect(JSON.stringify(record)).not.toContain(created.body.recoveryKey);
  expect(JSON.stringify(record)).not.toContain(password);
});
it("authenticates cookies across instances and rejects unauthorized sockets and spoofed senders", async () => {
  const { a, b } = servers;
  await a.request(signup);
  const missing = await a.request({ ...login, username: "nobody" });
  expect(missing.status).toBe(401);
  expect(
    (await a.request({ ...login, password: "wrong password" })).body,
  ).toEqual(missing.body);
  const session = await a.request(login);
  expect(session.headers.get("set-cookie")).toContain("HttpOnly");
  expect((await b.request(undefined, session.cookie)).body).toEqual({
    username: "alice",
  });
  expect(
    (await b.request(undefined, session.cookie + "x")).body.username,
  ).toBeNull();
  const rejected = a.socket("");
  expect(String((await once(rejected, "error"))[0])).toContain("401");
  const ws = await b.open(session.cookie);
  ws.send(
    JSON.stringify({
      from: "bob",
      to: "eve",
      id: randomUUID(),
      payload: { kind: "leave" },
    }),
  );
  expect((await once(ws, "close"))[0]).toBe(1008);
  const other = await b.open(session.cookie);
  const closed = once(other, "close");
  await a.request({ action: "logout" }, session.cookie);
  expect((await closed)[0]).toBe(4001);
  expect((await b.request(undefined, session.cookie)).body.username).toBeNull();
});
it("rotates the WRK, consumes a reset once, and revokes the previous login", async () => {
  const { a, b } = servers;
  const username = "bob";
  const created = await a.request({ ...signup, username });
  const old = await a.request({ ...login, username });
  const recover = { action: "recover", recoveryKey: created.body.recoveryKey };
  expect(
    (await b.request({ ...recover, recoveryKey: "0".repeat(64) })).status,
  ).toBe(401);
  const grant = await b.request(recover);
  expect(grant.status).toBe(200);
  expect((await a.request(undefined, grant.cookie)).body.username).toBeNull();
  const next = "a new password";
  const reset = { action: "reset", password: next, confirm_password: next };
  expect((await a.request(reset, old.cookie)).status).toBe(401);
  const results = await Promise.all([
    a.request(reset, grant.cookie),
    b.request(reset, grant.cookie),
  ]);
  expect(results.map((r) => r.status).sort()).toEqual([200, 401]);
  const replacement = results.find((r) => r.status === 200)!.body.recoveryKey;
  expect(replacement).not.toBe(recover.recoveryKey);
  expect((await a.request(recover)).status).toBe(401);
  expect(
    (await a.request({ ...recover, recoveryKey: replacement })).status,
  ).toBe(200);
  expect((await b.request(undefined, old.cookie)).body.username).toBeNull();
  expect((await b.request({ ...login, username })).status).toBe(401);
  expect((await a.request({ ...login, username, password: next })).status).toBe(
    200,
  );
});
it("shares per-username throttling between instances", async () => {
  const { a, b } = servers;
  // A minute boundary can split a burst across two buckets. With 18
  // attempts both buckets combined still admit at most 16.
  const responses = await Promise.all(
    Array.from({ length: 18 }, (_, i) =>
      (i % 2 ? a : b).request({ ...login, username: "limited" }),
    ),
  );
  expect(
    responses.filter((r) => r.status === 429).length,
  ).toBeGreaterThanOrEqual(2);
});
it("routes invitations over the shared stream and rechecks connected users", async () => {
  const { a, b } = servers;
  const username = "sarah";
  await a.request(signup);
  await a.request({ ...signup, username });
  const sender = await a.open((await a.request({ ...login, username })).cookie);
  const receiver = await b.open((await b.request(login)).cookie);
  const message = {
    id: randomUUID(),
    to: "alice",
    payload: { kind: "invite", mode: "chat", conference: false },
  };
  const next = once(receiver, "message");
  sender.send(JSON.stringify(message));
  expect(JSON.parse((await next)[0].toString())).toEqual({
    ...message,
    from: username,
  });
  await new Promise((resolve) => setTimeout(resolve, 550));
  const closed = once(sender, "close");
  await b.db.accounts.updateOne({ _id: username }, { $inc: { version: 1 } });
  expect((await closed)[0]).toBe(4001);
  receiver.close();
});
