import express, { type ErrorRequestHandler } from "express";
import { MongoServerError } from "mongodb";
import { authRequest } from "../shared/protocol.js";
import {
  cookie,
  digest,
  hashPassword,
  identify,
  matches,
  newKey,
  sameOrigin,
} from "./credentials.js";
import { database, type Database } from "./database.js";
import { address, allowed } from "./limits.js";

async function revoke(db: Database, username: string, version: number) {
  await db.events.insertOne({
    revoke: username,
    version,
    expiresAt: new Date(Date.now() + 60000),
  });
}

export function auth(getDb = database) {
  const app = express();
  app.disable("x-powered-by");
  app.use((req, res, next) => {
    res.set("Cache-Control", "no-store");
    if (
      req.method !== "GET" &&
      (!sameOrigin(req) || !req.is("application/json"))
    ) {
      res.status(403).json({ error: "Use the Doot app on this origin." });
      return;
    }
    next();
  });
  app.use(express.json({ limit: "4kb" }));
  app.get("/api/auth", async (req, res) => {
    if (!req.headers.cookie) {
      res.json({ username: null });
      return;
    }
    const db = await getDb();
    if (!(await allowed(db, "session:" + address(req), 600))) {
      res.status(429).json({ error: "Try again in a minute." });
      return;
    }
    const user = await identify(db, req);
    res.json({ username: user?.username ?? null });
  });
  app.post("/api/auth", async (req, res) => {
    const db = await getDb();
    const reject = () =>
      res
        .set("Retry-After", "60")
        .status(429)
        .json({ error: "Too many attempts. Try again in a minute." });
    const ip = address(req);
    if (!(await allowed(db, "auth:" + ip, 300))) {
      reject();
      return;
    }
    const parsed = authRequest.safeParse(req.body);
    if (!parsed.success) {
      res
        .status(400)
        .json({ error: parsed.error.issues[0]?.message ?? "Invalid request" });
      return;
    }
    const data = parsed.data;
    if (
      "username" in data &&
      !(await allowed(db, data.action + ":" + data.username, 8))
    ) {
      reject();
      return;
    }
    switch (data.action) {
      case "signup": {
        const { recoveryKey, recoveryHash } = newKey();
        const passwordHash = await hashPassword(data.password);
        try {
          await db.accounts.insertOne({
            _id: data.username,
            passwordHash,
            recoveryHash,
            version: 1,
          });
        } catch (error) {
          if (!(error instanceof MongoServerError && error.code === 11000))
            throw error;
          res.status(409).json({ error: "Username is taken." });
          return;
        }
        res.status(201).json({ username: data.username, recoveryKey });
        return;
      }
      case "login": {
        const account = await db.accounts.findOne({ _id: data.username });
        if (
          !(await matches(data.password, account?.passwordHash)) ||
          !account
        ) {
          res.status(401).json({ error: "Invalid username or password." });
          return;
        }
        res
          .set("Set-Cookie", await cookie("session", account))
          .json({ username: account._id });
        return;
      }
      case "recover": {
        if (!(await allowed(db, "recover:" + ip, 10))) {
          reject();
          return;
        }
        const account = await db.accounts.findOne({
          recoveryHash: digest(data.recoveryKey),
        });
        if (!account) {
          res.status(401).json({ error: "Invalid recovery key." });
          return;
        }
        res
          .set("Set-Cookie", await cookie("reset", account))
          .json({ username: account._id });
        return;
      }
      case "reset": {
        const user = await identify(db, req, "reset");
        if (!user) {
          res.status(401).json({ error: "Enter a valid recovery key again." });
          return;
        }
        const { recoveryHash, recoveryKey } = newKey();
        const passwordHash = await hashPassword(data.password);
        // Only one concurrent reset can advance this version.
        const result = await db.accounts.updateOne(
          { _id: user.username, version: user.version },
          { $inc: { version: 1 }, $set: { passwordHash, recoveryHash } },
        );
        if (!result.modifiedCount) {
          res.status(401).json({ error: "Recovery already used." });
          return;
        }
        await revoke(db, user.username, user.version).catch(() =>
          console.warn("Session notification delayed"),
        );
        res
          .set("Set-Cookie", await cookie("reset"))
          .json({ username: user.username, recoveryKey });
        return;
      }
      case "logout": {
        const user = await identify(db, req);
        if (user) {
          await db.accounts.updateOne(
            { _id: user.username, version: user.version },
            { $inc: { version: 1 } },
          );
          await revoke(db, user.username, user.version);
        }
        res
          .set(
            "Set-Cookie",
            await Promise.all([cookie("session"), cookie("reset")]),
          )
          .json({ username: null });
      }
    }
  });
  const onError: ErrorRequestHandler = (error, _req, res, _next) => {
    if (error.status === 400 || error.status === 413) {
      res.status(error.status).json({ error: "Invalid request." });
      return;
    }
    res
      .status(503)
      .json({ error: "Account service unavailable. Please retry." });
  };
  app.use(onError);
  return app;
}
