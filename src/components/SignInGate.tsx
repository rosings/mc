import { useState, type FormEvent, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../lib/auth";
import { GoogleG } from "./AccountBox";
import AwHeader, { DarkCard } from "./AwHeader";

/**
 * Shows a Google sign-in screen until the visitor is signed in, then locks the app
 * behind an access-code prompt until the account has redeemed a valid code.
 */
export default function SignInGate({ children }: { children: ReactNode }) {
  const { user, loading, approved, signIn, submitCode, signOut } = useAuth();
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (loading) return null;
  if (user && approved) return <>{children}</>;

  if (!user)
    return (
      <div>
        <AwHeader pageName="Sign In" right={<></>} />
        <div className="bg-light aw-section">
          <DarkCard title="Sign in to continue" className="mx-auto aw-signin">
            <p>Sign in with your Google account to take practice tests. Your progress is saved to your account.</p>
            <button className="btn btn-light border aw-google-btn" onClick={() => void signIn()}>
              <GoogleG /> Sign in with Google
            </button>
            <p className="small text-muted mt-3 mb-0">
              By signing in, you agree to the <Link to="/legal">Terms of Use and Legal Disclaimer</Link>, including its
              limitation of liability and arbitration terms. If you are a minor, a parent or guardian must agree on your behalf.
            </p>
          </DarkCard>
        </div>
      </div>
    );

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!code.trim()) {
      setError("Enter your access code.");
      return;
    }
    setBusy(true);
    setError(null);
    const err = await submitCode(code);
    if (err) setError(err);
    setBusy(false);
  };

  return (
    <div>
      <AwHeader pageName="Access Code" right={<></>} />
      <div className="bg-light aw-section">
        <DarkCard title="Enter your access code" className="mx-auto aw-signin">
          <p>You're signed in as {user.email ?? "a Google user"}. Enter an access code to unlock practice tests.</p>
          <form onSubmit={(e) => void onSubmit(e)}>
            <div className="form-group">
              <label htmlFor="access-code">Access code</label>
              <input
                id="access-code"
                className={`form-control${error ? " is-invalid" : ""}`}
                value={code}
                onChange={(e) => setCode(e.target.value)}
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                autoFocus
              />
              {error && <div className="invalid-feedback">{error}</div>}
            </div>
            <button type="submit" className="btn btn-primary" disabled={busy}>Unlock</button>
            <button type="button" className="btn btn-link" onClick={() => void signOut()}>Sign out</button>
          </form>
        </DarkCard>
      </div>
    </div>
  );
}
