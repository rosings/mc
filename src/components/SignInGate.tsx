import { useState, type FormEvent, type ReactNode } from "react";
import { useAuth } from "../lib/auth";
import { GoogleG } from "./AccountBox";
import AwHeader, { DarkCard } from "./AwHeader";

/**
 * Shows a sign-in screen until the visitor is signed in with a valid access code;
 * renders the app after that.
 */
export default function SignInGate({ children }: { children: ReactNode }) {
  const { user, loading, approved, signIn, submitCode, signOut } = useAuth();
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (loading) return null;
  if (user && approved) return <>{children}</>;

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!code.trim()) {
      setError("Enter your access code.");
      return;
    }
    setBusy(true);
    setError(null);
    const err = user ? await submitCode(code) : await signIn(code);
    // on success signIn navigates away to Google, so keep the button disabled
    if (err) {
      setError(err);
      setBusy(false);
    }
  };

  return (
    <div>
      <AwHeader pageName="Sign In" right={<></>} />
      <div className="bg-light aw-section">
        <DarkCard title={user ? "Enter your access code" : "Sign in to continue"} className="mx-auto aw-signin">
          <p>
            {user
              ? `You're signed in as ${user.email ?? "a Google user"}. Enter your access code to continue.`
              : "Enter your access code, then sign in with your Google account to take practice tests. Your progress is saved to your account."}
          </p>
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
            {user ? (
              <>
                <button type="submit" className="btn btn-primary" disabled={busy}>Continue</button>
                <button type="button" className="btn btn-link" onClick={() => void signOut()}>Sign out</button>
              </>
            ) : (
              <button type="submit" className="btn btn-light border aw-google-btn" disabled={busy}>
                <GoogleG /> Sign in with Google
              </button>
            )}
          </form>
        </DarkCard>
      </div>
    </div>
  );
}
