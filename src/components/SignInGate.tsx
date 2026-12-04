import type { ReactNode } from "react";
import { useAuth } from "../lib/auth";
import { GoogleG } from "./AccountBox";
import AwHeader, { DarkCard } from "./AwHeader";

/** Shows a sign-in screen until the visitor is signed in; renders the app after that. */
export default function SignInGate({ children }: { children: ReactNode }) {
  const { user, loading, signIn } = useAuth();
  if (loading) return null;
  if (user) return <>{children}</>;

  return (
    <div>
      <AwHeader pageName="Sign In" right={<></>} />
      <div className="bg-light aw-section">
        <DarkCard title="Sign in to continue" className="mx-auto aw-signin">
          <p>Sign in with your Google account to take practice tests. Your progress is saved to your account.</p>
          <button className="btn btn-light border aw-google-btn" onClick={() => void signIn()}>
            <GoogleG /> Sign in with Google
          </button>
        </DarkCard>
      </div>
    </div>
  );
}
