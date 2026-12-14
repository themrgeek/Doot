import { argon2, createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { parse, serialize } from "cookie";
import { SignJWT, jwtVerify } from "jose";
import type { IncomingMessage } from "node:http";
import type { Account, Database } from "./database.js";

export const digest = (text: string) =>
  createHash("sha256").update(text).digest("hex");
export function newKey() {
  const recoveryKey = randomBytes(32).toString("hex");
  return { recoveryKey, recoveryHash: digest(recoveryKey) };
}

const parameters = { memory: 19456, passes: 2, parallelism: 1, tagLength: 32 };
const profile = `argon2id$v=19$m=${parameters.memory},t=${parameters.passes},p=${parameters.parallelism}`;
function derive(message: string, nonce: Buffer) {
  return new Promise<Buffer>((resolve, reject) => {
    argon2(
      "argon2id",
      {
        message,
        nonce,
        ...parameters,
      },
      (error, hash) => (error ? reject(error) : resolve(hash)),
    );
  });
}
export async function hashPassword(password: string) {
  const salt = randomBytes(16);
  const hash = await derive(password, salt);
  return ["", profile, salt.toString("base64"), hash.toString("base64")].join(
    "$",
  );
}
export async function matches(password: string, encoded?: string) {
  // Spend the same work for an unknown account.
  const [salt, hash] = encoded?.split("$").slice(-2) ?? [];
  const candidate = await derive(
    password,
    salt ? Buffer.from(salt, "base64") : randomBytes(16),
  );
  const expected = Buffer.from(hash ?? "", "base64");
  return (
    !!encoded &&
    encoded.startsWith("$" + profile + "$") &&
    expected.length === candidate.length &&
    timingSafeEqual(candidate, expected)
  );
}

type Purpose = "session" | "reset";
export function secret() {
  const key = process.env.JWT_SECRET;
  if (!key || Buffer.byteLength(key) < 32)
    throw new Error("JWT_SECRET must be at least 32 bytes");
  return Buffer.from(key);
}
export function sameOrigin(req: IncomingMessage) {
  const scheme = process.env.VERCEL || process.env.TLS_CERT ? "https" : "http";
  return req.headers.origin === scheme + "://" + req.headers.host;
}
export async function cookie(purpose: Purpose, account?: Account) {
  const seconds = purpose === "reset" ? 300 : 28800;
  const token = account
    ? await new SignJWT({ version: account.version })
        .setProtectedHeader({ alg: "HS256" })
        .setIssuer("doot")
        .setAudience(purpose)
        .setSubject(account._id)
        .setIssuedAt()
        .setExpirationTime(Math.floor(Date.now() / 1000) + seconds)
        .sign(secret())
    : "";
  return serialize("doot_" + purpose, token, {
    httpOnly: true,
    sameSite: "strict",
    secure: Boolean(process.env.VERCEL || process.env.TLS_CERT),
    maxAge: account ? seconds : 0,
    path: purpose === "reset" ? "/api/auth" : "/api",
  });
}
export async function identify(
  db: Database,
  req: IncomingMessage,
  purpose: Purpose = "session",
) {
  const token = parse(req.headers.cookie ?? "")["doot_" + purpose];
  if (!token) return null;
  const result = await jwtVerify(token, secret(), {
    issuer: "doot",
    audience: purpose,
    algorithms: ["HS256"],
    requiredClaims: ["exp", "sub"],
  }).catch(() => null);
  const claims = result?.payload;
  if (!claims?.sub || typeof claims.version !== "number" || !claims.exp)
    return null;
  const account = await db.accounts.findOne(
    { _id: claims.sub, version: claims.version },
    { projection: { _id: 1 } },
  );
  return account
    ? {
        username: account._id,
        version: claims.version,
        expires: claims.exp * 1000,
      }
    : null;
}
