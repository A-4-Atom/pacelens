import { type FormEvent, useState } from "react";
import { Link, Navigate, useLocation } from "react-router-dom";
import { useAuth } from "../auth/AuthContext.js";

export function LoginPage() {
  const location = useLocation();
  const isSignup = location.pathname === "/signup";
  const { authMode, user, isLoading, error, signInWithEntra, signInLocal } = useAuth();

  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  if (!isLoading && user) {
    return <Navigate to="/sessions" replace />;
  }

  const onLocalSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setLocalError(null);
    try {
      await signInLocal(email, name);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : "Failed to sign in");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-100 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <header className="border-b border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="mx-auto flex max-w-4xl items-center justify-between px-4 py-3.5">
          <Link to="/" className="text-lg font-extrabold tracking-tight">
            Pace<span className="text-red-600 dark:text-red-500">Lens</span>
          </Link>
          <Link
            to="/"
            className="text-sm font-medium text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"
          >
            Back to analyzer
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-md px-4 py-14">
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <h1 className="text-xl font-extrabold tracking-tight">
            {isSignup ? "Create your PaceLens account" : "Sign in to PaceLens"}
          </h1>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
            Save shared telemetry links to <strong>My sessions</strong>, claim anonymous shares from
            this browser, and manage or delete sessions from any device.
          </p>

          {authMode === "none" && (
            <div className="mt-5 rounded-xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-200">
              Account sign-in is not configured in this build. You can still analyze telemetry
              locally and create anonymous share links.
            </div>
          )}

          {authMode === "entra" && (
            <div className="mt-6 space-y-3">
              <button
                type="button"
                disabled={isLoading}
                onClick={() => void signInWithEntra(isSignup)}
                className="w-full rounded-xl bg-red-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-60"
              >
                {isSignup ? "Sign up with Microsoft" : "Continue with Microsoft"}
              </button>
              <p className="text-center text-xs text-slate-500 dark:text-slate-400">
                Works with personal Microsoft accounts (Outlook, Xbox, Hotmail) and work or school
                Entra accounts.
              </p>
            </div>
          )}

          {authMode === "local" && (
            <form onSubmit={(e) => void onLocalSubmit(e)} className="mt-6 space-y-4">
              <div className="rounded-xl border border-sky-200 bg-sky-50 px-3 py-2 text-xs text-sky-900 dark:border-sky-900 dark:bg-sky-950/40 dark:text-sky-200">
                Local development auth mode active (no Entra tenant required).
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Display name
                </label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Alex Driver"
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-red-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Email
                </label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="driver@pacelens.local"
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-red-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>
              <button
                type="submit"
                disabled={submitting || isLoading}
                className="w-full rounded-xl bg-red-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-60"
              >
                {submitting ? "Signing in…" : isSignup ? "Create local account" : "Sign in"}
              </button>
            </form>
          )}

          {(localError || error) && (
            <div
              role="alert"
              className="mt-4 rounded-xl border border-red-300 bg-red-50 px-3.5 py-2.5 text-xs text-red-800 dark:border-red-900 dark:bg-red-950/60 dark:text-red-200"
            >
              {localError ?? error}
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
