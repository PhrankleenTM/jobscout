import { useState, type FormEvent } from "react";
import { authClient } from "./auth";
import Loader from "./Loader";
import BrandMark from "./BrandMark";
import { PasswordInput } from "./PasswordInput";

type Mode = "signin" | "signup" | "forgot" | "sent" | "reset" | "done";

const resetClient = authClient as unknown as {
  requestPasswordReset: (input: { email: string; redirectTo: string }) => Promise<{ error?: { message?: string } | null }>;
  resetPassword: (input: { newPassword: string; token: string }) => Promise<{ error?: { message?: string } | null }>;
  signIn: { social: (input: { provider: string; callbackURL?: string }) => Promise<{ error?: { message?: string } | null }> };
};

const initialMode = (): Mode => (new URLSearchParams(window.location.search).get("token") ? "reset" : "signin");

/** A plain message when the auth server sends the user back with an error. */
function returnedAuthError(): string {
  const params = new URLSearchParams(window.location.search);
  const raw = params.get("error_description") ?? params.get("error") ?? "";
  if (!raw) return "";
  console.warn("Auth returned:", raw);
  const text = raw.toLowerCase();
  if (text.includes("account_not_linked")) {
    return "This email already has an account. Sign in with your password, then link Google under Settings, Sign-in methods.";
  }
  if (text.includes("access_denied")) return "Google sign-in was cancelled.";
  if (text.includes("redirect_uri_mismatch")) return "Google sign-in is not set up correctly yet.";
  return "Google sign-in could not finish. Try again.";
}

export default function AuthScreen() {
  const [mode, setMode] = useState<Mode>(initialMode);
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(returnedAuthError);

  const token = new URLSearchParams(window.location.search).get("token") ?? "";

  const signIn = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    const { error: err } = await authClient.signIn.email({ email, password });
    if (err) {
      setBusy(false);
      setError(err.message || "That email and password did not work.");
      return;
    }
    // A full reload picks up the new session even if the session hook has not updated yet.
    window.location.replace("/");
  };

  const signUp = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const { error: err } = await authClient.signUp.email({
        email,
        password,
        name: name.trim() || email.split("@")[0],
      });
      if (err) {
        setError(err.message || "That account could not be created.");
        if (/exist|already/i.test(err.message ?? "")) setMode("signin");
        return;
      }
      // Signing up may already sign the user in. Try the password too, then
      // reload either way so the app can read whatever session exists.
      await authClient.signIn.email({ email, password }).catch(() => null);
      window.location.replace("/");
    } catch (err) {
      setError(err instanceof Error ? err.message : "The account could not be created. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  };

  const google = async () => {
    setBusy(true);
    setError("");
    try {
      const { error: err } = await resetClient.signIn.social({ provider: "google", callbackURL: window.location.origin });
      if (err) setError(err.message || "Google sign-in could not start.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Google sign-in could not start.");
    } finally {
      setBusy(false);
    }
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
      <header className="hero auth-hero">
        <div className="brand"><BrandMark size={28} />Job Scout</div>
        <h1>Your private <em>job search</em>.</h1>
        <p className="hint auth-hint">Sign in to reach your settings and CV. Your details stay in your own account.</p>
      </header>

      <main>
        <section className="card">
          {(mode === "signin" || mode === "signup") && (
            <>
              <button className="google" type="button" onClick={() => void google()} disabled={busy}>
                <svg viewBox="0 0 48 48" width="18" height="18" aria-hidden="true">
                  <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
                  <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
                  <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
                  <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
                </svg>
                Continue with Google
              </button>
              <div className="or">or</div>
            </>
          )}
          {mode === "signin" && (
            <form className="field" onSubmit={signIn}>
              <h2>Sign in</h2>
              <label className="field" htmlFor="auth-email">
                <span className="label">Email</span>
                <input id="auth-email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
              </label>
              <label className="field" htmlFor="auth-password">
                <span className="label">Password</span>
                <PasswordInput id="auth-password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
              </label>
              {error && <p className="error" role="alert">{error}</p>}
              <button className="primary" type="submit" disabled={busy}>
                {busy ? <span className="btn-busy" aria-busy="true"><Loader size={14} />Signing in...</span> : "Sign in"}
              </button>
              <button className="link" type="button" onClick={() => { setMode("signup"); setError(""); }}>Create an account</button>
              <button className="link" type="button" onClick={() => { setMode("forgot"); setError(""); }}>Forgot your password?</button>
            </form>
          )}

          {mode === "signup" && (
            <form className="field" onSubmit={signUp}>
              <h2>Create your account</h2>
              <label className="field" htmlFor="signup-name">
                <span className="label">Your name</span>
                <input id="signup-name" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} />
              </label>
              <label className="field" htmlFor="signup-email">
                <span className="label">Email</span>
                <input id="signup-email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
              </label>
              <label className="field" htmlFor="signup-password">
                <span className="label">Password</span>
                <span className="hint">At least 8 characters.</span>
                <PasswordInput id="signup-password" autoComplete="new-password" minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} required />
              </label>
              <p className="hint">By creating an account you accept the <a href="/terms.html" target="_blank" rel="noreferrer">terms</a> and <a href="/privacy.html" target="_blank" rel="noreferrer">privacy policy</a>.</p>
              {error && <p className="error" role="alert">{error}</p>}
              <button className="primary" type="submit" disabled={busy}>
                {busy ? <span className="btn-busy" aria-busy="true"><Loader size={14} />Creating...</span> : "Create account"}
              </button>
              <button className="link" type="button" onClick={() => { setMode("signin"); setError(""); }}>I already have an account</button>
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
              <button className="primary" type="submit" disabled={busy}>
                {busy ? <span className="btn-busy" aria-busy="true"><Loader size={14} />Sending...</span> : "Send reset link"}
              </button>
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
                <PasswordInput id="new-password" autoComplete="new-password" minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} required />
              </label>
              {error && <p className="error" role="alert">{error}</p>}
              <button className="primary" type="submit" disabled={busy}>
                {busy ? <span className="btn-busy" aria-busy="true"><Loader size={14} />Saving...</span> : "Save password"}
              </button>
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
