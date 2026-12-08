import { useState, type FormEvent } from "react";
import { authClient } from "./auth";

type Mode = "signin" | "forgot" | "sent" | "reset" | "done";

const resetClient = authClient as unknown as {
  requestPasswordReset: (input: { email: string; redirectTo: string }) => Promise<{ error?: { message?: string } | null }>;
  resetPassword: (input: { newPassword: string; token: string }) => Promise<{ error?: { message?: string } | null }>;
};

const initialMode = (): Mode => (new URLSearchParams(window.location.search).get("token") ? "reset" : "signin");

export default function AuthScreen() {
  const [mode, setMode] = useState<Mode>(initialMode);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const token = new URLSearchParams(window.location.search).get("token") ?? "";

  const signIn = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    const { error: err } = await authClient.signIn.email({ email, password });
    setBusy(false);
    if (err) setError(err.message || "That email and password did not work.");
  };

  const forgot = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    const { error: err } = await resetClient.requestPasswordReset({
      email,
      redirectTo: `${window.location.origin}/reset-password`,
    });
    setBusy(false);
    if (err) setError(err.message || "The reset email could not be sent.");
    else setMode("sent");
  };

  const reset = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    const { error: err } = await resetClient.resetPassword({ newPassword: password, token });
    setBusy(false);
    if (err) {
      setError(err.message || "The new password could not be saved. Request a fresh link.");
      return;
    }
    window.history.replaceState({}, "", "/");
    setMode("done");
  };

  return (
    <div className="app auth">
      <header className="hero">
        <div className="radar" aria-hidden="true"><i /><i /><i /></div>
        <div className="brand"><span aria-hidden="true">◎</span> Job Scout</div>
        <h1>Your private job search.</h1>
        <p className="hint auth-hint">Sign in to reach your settings and CV. Only this account is allowed.</p>
      </header>

      <main>
        <section className="card">
          {mode === "signin" && (
            <form className="field" onSubmit={signIn}>
              <h2>Sign in</h2>
              <label className="field" htmlFor="auth-email">
                <span className="label">Email</span>
                <input id="auth-email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
              </label>
              <label className="field" htmlFor="auth-password">
                <span className="label">Password</span>
                <input id="auth-password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
              </label>
              {error && <p className="error" role="alert">{error}</p>}
              <button className="primary" type="submit" disabled={busy}>{busy ? "Signing in..." : "Sign in"}</button>
              <button className="link" type="button" onClick={() => { setMode("forgot"); setError(""); }}>Forgot your password?</button>
            </form>
          )}

          {mode === "forgot" && (
            <form className="field" onSubmit={forgot}>
              <h2>Reset your password</h2>
              <p className="hint">Enter your email and I will send a reset link. It works for one hour.</p>
              <label className="field" htmlFor="forgot-email">
                <span className="label">Email</span>
                <input id="forgot-email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
              </label>
              {error && <p className="error" role="alert">{error}</p>}
              <button className="primary" type="submit" disabled={busy}>{busy ? "Sending..." : "Send reset link"}</button>
              <button className="link" type="button" onClick={() => { setMode("signin"); setError(""); }}>Back to sign in</button>
            </form>
          )}

          {mode === "sent" && (
            <div className="field">
              <h2>Check your email</h2>
              <p className="hint">If {email} matches your account, a reset link is on its way. Open it on this device.</p>
              <button className="link" type="button" onClick={() => { setMode("signin"); setError(""); }}>Back to sign in</button>
            </div>
          )}

          {mode === "reset" && (
            <form className="field" onSubmit={reset}>
              <h2>Choose a new password</h2>
              <label className="field" htmlFor="new-password">
                <span className="label">New password</span>
                <input id="new-password" type="password" autoComplete="new-password" minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} required />
              </label>
              {error && <p className="error" role="alert">{error}</p>}
              <button className="primary" type="submit" disabled={busy}>{busy ? "Saving..." : "Save password"}</button>
            </form>
          )}

          {mode === "done" && (
            <div className="field">
              <h2>Password saved</h2>
              <p className="hint">You can sign in now with your new password.</p>
              <button className="primary" type="button" onClick={() => setMode("signin")}>Go to sign in</button>
            </div>
          )}
        </section>
        <footer>Job Scout. Your details stay in your own Neon database.</footer>
      </main>
    </div>
  );
}
