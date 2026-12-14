import type { AuthRequest, AuthResult } from "../../../shared/protocol";
export async function account(input?: AuthRequest): Promise<AuthResult> {
  const res = await fetch(
    "/api/auth",
    input
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(input),
        }
      : {},
  );
  const body = await res.json();
  if (!res.ok) throw new Error(body.error ?? "Try again later.");
  return body;
}
