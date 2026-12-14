import { useState, type FormEvent } from "react";
import {
  User,
  UserPlus,
  LogIn,
  ArrowLeft,
  Loader2,
  Copy,
  Key,
  Shield,
} from "lucide-react";
import { account } from "../../services/api";
import { notify, useAuthStore } from "../../store";

type Mode = "select" | "signup" | "login" | "recover" | "reset" | "key";
const labels = {
  signup: "Create account",
  login: "Login",
  recover: "Verify recovery key",
  reset: "Reset password",
};
export default function AuthView() {
  const [mode, setMode] = useState<Mode>("select");
  const [name, setName] = useState("");
  const [loading, setLoading] = useState(false);
  const [key, setKey] = useState("");
  const [error, setError] = useState("");
  function go(next: Mode) {
    setMode(next);
    setError("");
    setKey("");
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (loading || mode === "key" || mode === "select") return;
    const data = new FormData(event.currentTarget);
    const password = String(data.get("password") ?? "");
    const confirm_password = String(data.get("confirm_password") ?? "");
    if (
      (mode === "signup" || mode === "reset") &&
      password !== confirm_password
    ) {
      setError("Passwords must match.");
      return;
    }
    setLoading(true);
    setError("");
    try {
      const result = await account(
        mode === "recover"
          ? { action: mode, recoveryKey: String(data.get("recoveryKey")) }
          : mode === "login"
            ? { action: mode, username: name, password }
            : mode === "signup"
              ? { action: mode, username: name, password, confirm_password }
              : { action: mode, password, confirm_password },
      );
      setName(result.username ?? "");
      if (mode === "login") {
        const session = await account();
        if (session.username !== result.username)
          throw new Error(
            "Could not confirm login. Check your cookie settings.",
          );
        useAuthStore.setState({ username: session.username });
      } else if (mode === "recover") go("reset");
      else if (result.recoveryKey) {
        setKey(result.recoveryKey);
        setMode("key");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to reach Doot.");
    } finally {
      setLoading(false);
    }
  }
  return (
    <div className="min-h-screen min-h-[100dvh] flex items-center justify-center px-3 py-4 sm:p-4 safe-top safe-bottom">
      <div className="w-full max-w-md">
        <div className="text-center mb-6 sm:mb-8">
          <div className="inline-flex items-center justify-center w-16 h-16 sm:w-20 sm:h-20 rounded-full bg-primary-900/30 border border-primary-700 mb-3 sm:mb-4 animate-pulse-glow">
            <User className="w-8 h-8 sm:w-10 sm:h-10 text-primary-500" />
          </div>
          <h1 className="text-2xl sm:text-3xl font-bold glow-text mb-2">
            DOOT
          </h1>
          <p className="text-sm sm:text-base text-primary-700">
            Private messages and calls
          </p>
        </div>
        <div className="cyber-card animate-fade-in">
          {mode === "select" ? (
            <>
              <h2 className="text-base sm:text-lg font-semibold text-center mb-3">
                Choose Your Path
              </h2>
              <p className="text-sm text-primary-700 text-center mb-6">
                Create a Doot account or sign in with your username.
              </p>
              <div className="space-y-3">
                <button
                  onClick={() => go("signup")}
                  className="terminal-btn flex items-center justify-center gap-3"
                >
                  <UserPlus size={20} />
                  New User - Sign Up
                </button>
                <button
                  onClick={() => go("login")}
                  className="terminal-btn-secondary flex items-center justify-center gap-3"
                >
                  <LogIn size={20} />
                  Existing User - Login
                </button>
              </div>
            </>
          ) : mode === "key" ? (
            <div className="space-y-4">
              <h2 className="font-semibold flex items-center gap-2">
                <Shield />
                Save your Whisp Recovery Key
              </h2>
              <p className="text-sm text-primary-600">
                This is the only time Doot will show this key for{" "}
                <strong>{name}</strong>. Anyone with it can reset your password.
                Store it privately and replace any older key.
              </p>
              <code
                className="block break-all p-3 border border-primary-800 rounded"
                data-testid="wrk"
              >
                {key}
              </code>
              <button
                className="terminal-btn-secondary flex gap-2 justify-center"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(key);
                    notify("Key copied", "success");
                  } catch {
                    notify("Select and copy the key manually.");
                  }
                }}
              >
                <Copy size={18} />
                Copy key
              </button>
              <button className="terminal-btn" onClick={() => go("login")}>
                I saved my key · Login
              </button>
            </div>
          ) : (
            <form key={mode} onSubmit={submit} className="space-y-4">
              <button
                type="button"
                disabled={loading}
                className="flex items-center gap-2 text-primary-600 text-sm"
                onClick={() => go("select")}
              >
                <ArrowLeft size={16} />
                Back
              </button>
              <h2 className="font-semibold text-lg">
                {labels[mode]}
                {mode === "reset" && " for " + name}
              </h2>
              {(mode === "signup" || mode === "login") && (
                <label className="block text-sm">
                  Username
                  <input
                    className="terminal-input mt-2"
                    required
                    autoComplete="username"
                    minLength={3}
                    maxLength={32}
                    pattern="[a-zA-Z0-9_]+"
                    title="3–32 letters, numbers or underscores"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                  />
                </label>
              )}
              {mode === "recover" ? (
                <label className="block text-sm">
                  Whisp Recovery Key (WRK)
                  <input
                    className="terminal-input mt-2"
                    name="recoveryKey"
                    type="password"
                    required
                    autoComplete="off"
                    placeholder="64 hexadecimal characters"
                  />
                </label>
              ) : (
                <>
                  <label className="block text-sm">
                    {mode === "reset" ? "New password" : "Password"}
                    <input
                      className="terminal-input mt-2"
                      type="password"
                      name="password"
                      autoComplete={
                        mode === "login" ? "current-password" : "new-password"
                      }
                      required
                      minLength={12}
                      maxLength={128}
                      placeholder="At least 12 characters"
                    />
                  </label>
                  {mode !== "login" && (
                    <label className="block text-sm">
                      Confirm password
                      <input
                        className="terminal-input mt-2"
                        type="password"
                        name="confirm_password"
                        autoComplete="new-password"
                        required
                        maxLength={128}
                      />
                    </label>
                  )}
                </>
              )}
              {error && (
                <p role="alert" className="text-sm text-red-400">
                  {error}
                </p>
              )}
              <button
                className="terminal-btn flex items-center justify-center gap-2"
                disabled={loading}
              >
                {loading && <Loader2 className="animate-spin" />}
                {labels[mode]}
              </button>
              {mode === "login" && (
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => go("recover")}
                  className="flex gap-2 items-center text-sm"
                >
                  <Key size={16} />
                  Forgot password?
                </button>
              )}
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
