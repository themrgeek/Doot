import { readFile } from "node:fs/promises";
import { test, expect, type Page } from "@playwright/test";

const password = "a long test password";
async function signup(page: Page, name: string) {
  await page.route("https://fonts.**", (route) => route.abort());
  await page.goto("/");
  await page.getByRole("button", { name: /Accept & Continue/i }).click();
  await page.getByRole("button", { name: /sign up/i }).click();
  await page.getByLabel("Username").fill(name);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByLabel("Confirm password").fill(password);
  await page.getByRole("button", { name: /Create account/i }).click();
  const key = await page.getByTestId("wrk").innerText();
  expect(key).toMatch(/^[0-9a-f]{64}$/);
  await page.getByRole("button", { name: /I saved/i }).click();
  return key;
}
async function login(page: Page, pass = password) {
  await page.getByLabel("Password", { exact: true }).fill(pass);
  await page.getByRole("button", { name: "Login", exact: true }).click();
  await expect(page.getByText("Connected", { exact: true })).toBeVisible();
}
test("recover with a WRK alone, rotate it and restore a login after refresh", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 720 });
  const key = await signup(page, "recovery");
  await page.getByText("Forgot password?").click();
  await page.getByLabel(/Whisp Recovery/).fill(key);
  await page.getByRole("button", { name: /Verify recovery/i }).click();
  const next = "new password for testing";
  await page.getByLabel("New password", { exact: true }).fill(next);
  await page.getByLabel("Confirm password").fill(next);
  await page.getByRole("button", { name: /Reset password/i }).click();
  expect(await page.getByTestId("wrk").innerText()).not.toBe(key);
  await page.getByRole("button", { name: /I saved/i }).click();
  await login(page, next);
  await page.reload();
  await expect(page.getByText("Connected", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: /Logout/i }).click();
  await expect(page.getByText("Choose Your Path")).toBeVisible();
});
test("two peers exchange text, a chunked file and video, then add a third peer", async ({
  browser,
}) => {
  const [a, b, c] = (await Promise.all(
    ["lily", "fern", "jade"].map(async (name) => {
      const page = await browser.newPage();
      await signup(page, name);
      await login(page);
      return page;
    }),
  )) as [Page, Page, Page];
  await a.getByRole("button", { name: "CHAT", exact: true }).click();
  await a.getByLabel("Friend’s username").fill("fern");
  await a.getByPlaceholder(/Shared code/).fill("shared secret 123");
  await a.getByRole("button", { name: /Connect Securely/i }).click();
  await b.getByLabel("Secret Code").fill("shared secret 123");
  await b.getByRole("button", { name: "Accept", exact: true }).click();
  await a.getByPlaceholder("Type a message...").fill("Hello Fern");
  await a.getByPlaceholder("Type a message...").press("Enter");
  await expect(b.getByText("Hello Fern")).toBeVisible();
  await b.locator("input[type=file]").setInputFiles({
    name: "sample.bin",
    mimeType: "application/octet-stream",
    buffer: Buffer.alloc(500000, 7),
  });
  await expect(a.getByText("sample.bin")).toBeVisible();
  const download = a.waitForEvent("download");
  await a.getByRole("button", { name: "Download file" }).click();
  const received = await readFile(await (await download).path());
  expect(received.equals(Buffer.alloc(500000, 7))).toBe(true);
  await a.getByTitle("Video Call").click();
  await b.getByRole("button", { name: "Accept call" }).click();
  await expect(a.locator("video").first()).toHaveJSProperty("paused", false);
  await expect(a.locator("video").first()).toHaveJSProperty("readyState", 4);
  await a.getByTitle("Add Participant").click();
  await a
    .getByPlaceholder("Enter username", { exact: true })
    .last()
    .fill("jade");
  await a.getByRole("button", { name: /Invite participant/i }).click();
  await c.getByRole("button", { name: "Accept call" }).click();
  for (const page of [a, b, c]) {
    await expect(page.locator("audio")).toHaveCount(2);
    await expect(page.locator("audio").last()).toHaveJSProperty(
      "paused",
      false,
    );
  }
  await a.getByTitle("End Call", { exact: true }).click();
  await expect(b.getByTitle("End Call", { exact: true })).toHaveCount(0);
  await expect(b.getByPlaceholder("Type a message...")).toBeVisible();
  await b.getByTitle("Audio Call").click();
  await a.getByRole("button", { name: "Accept call" }).click();
  await expect(b.locator("audio")).toHaveJSProperty("paused", false);
  await expect(a.locator("video")).toHaveCount(0);
  await a.getByTitle("Mute", { exact: true }).click();
  await expect(a.getByTitle("Unmute", { exact: true })).toBeVisible();
  await a.getByTitle("End Call", { exact: true }).click();
});
