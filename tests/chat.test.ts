import { it, expect } from "vitest";
import { randomUUID } from "node:crypto";
import { chatKey, seal, unseal } from "../client/src/services/chat-key.js";

it("binds a chat description to its code, room and sender", async () => {
  const id = randomUUID();
  const code = "unique shared test phrase";
  const key = await chatKey(code, id);
  const data = await seal(key, "private description", "alice");
  expect(data).not.toContain("private description");
  expect(await unseal(await chatKey(code, id), data, "alice")).toBe(
    "private description",
  );
  await expect(unseal(key, data, "bob")).rejects.toThrow();
  await expect(
    unseal(await chatKey("another test phrase", id), data, "alice"),
  ).rejects.toThrow();
  await expect(
    unseal(await chatKey(code, randomUUID()), data, "alice"),
  ).rejects.toThrow();
});
