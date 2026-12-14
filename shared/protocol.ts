import { z } from "zod";

export const username = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9_]{3,32}$/, "Use 3–32 letters, numbers or underscores.");
const password = z.string().min(12, "Use at least 12 characters.").max(128);
const newPassword = { password, confirm_password: z.string().max(128) };
export const authRequest = z
  .discriminatedUnion("action", [
    z.strictObject({ action: z.literal("signup"), username, ...newPassword }),
    z.strictObject({ action: z.literal("login"), username, password }),
    z.strictObject({
      action: z.literal("recover"),
      recoveryKey: z
        .string()
        .trim()
        .toLowerCase()
        .regex(/^[a-f0-9]{64}$/, "Enter the 64-character recovery key."),
    }),
    z.strictObject({ action: z.literal("reset"), ...newPassword }),
    z.strictObject({ action: z.literal("logout") }),
  ])
  .refine(
    (data) =>
      !("confirm_password" in data) || data.password === data.confirm_password,
    "Passwords must match.",
  );
export type AuthRequest = z.input<typeof authRequest>;
export interface AuthResult {
  username: string | null;
  recoveryKey?: string;
}

export const modes = z.enum(["chat", "audio", "video"]);
export type Mode = z.infer<typeof modes>;
const invite = z.strictObject({
  kind: z.literal("invite"),
  mode: modes,
  conference: z.boolean(),
});
const description = z.strictObject({
  kind: z.enum(["offer", "answer"]),
  sdp: z.string().min(1).max(32000),
});
const control = z.strictObject({ kind: z.enum(["accept", "leave"]) });
const roster = z.strictObject({
  kind: z.literal("roster"),
  peers: z.array(username).max(6),
});
export const signal = z.strictObject({
  to: username,
  id: z.uuid(),
  payload: z.union([invite, description, control, roster]),
});
export type Signal = z.infer<typeof signal>;
export type Delivery = Signal & { from: string };
