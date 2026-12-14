import { randomUUID } from "node:crypto";
import { once } from "node:events";
import assert from "node:assert/strict";
import { harness } from "./harness.js";

const test = await harness();
try {
  const people = Array.from({ length: 100 }, (_, i) => ({
    username: "user" + i,
    server: i % 2 ? test.a : test.b,
  }));
  const password = "Test-only password";
  const start = performance.now();
  await Promise.all(
    people.map(async ({ server, username }) => {
      const result = await server.request({
        action: "signup",
        username,
        password,
        confirm_password: password,
      });
      assert.equal(result.status, 201);
    }),
  );
  const sockets = await Promise.all(
    people.map(async ({ username, server }) => {
      const login = await server.request({
        action: "login",
        username,
        password,
      });
      assert.equal(login.status, 200);
      return server.open(login.cookie);
    }),
  );
  console.log(
    "100 accounts signed up, logged in and connected in",
    Math.round(performance.now() - start),
    "ms",
  );
  const latencies: number[] = [];
  for (let round = 0; round < 5; round++) {
    const ids = people.map(() => randomUUID());
    const sent = performance.now();
    const received = sockets.map(async (ws, i) => {
      const [data] = await once(ws, "message", {
        signal: AbortSignal.timeout(15000),
      });
      const event = JSON.parse(data.toString());
      const sender = (i + 99) % 100;
      assert.equal(event.from, "user" + sender);
      assert.equal(event.to, "user" + i);
      assert.equal(event.id, ids[sender]);
      latencies.push(performance.now() - sent);
    });
    sockets.forEach((ws, i) =>
      ws.send(
        JSON.stringify({
          id: ids[i],
          to: "user" + ((i + 1) % 100),
          payload: { kind: "invite", mode: "chat", conference: false },
        }),
      ),
    );
    await Promise.all(received);
  }
  latencies.sort((a, b) => a - b);
  assert.equal(sockets.filter((ws) => ws.readyState === ws.OPEN).length, 100);
  console.log(
    "Delivered",
    latencies.length,
    "cross-instance signals. p95",
    Math.ceil(latencies[474]!),
    "ms",
  );
} finally {
  await test.close();
}
