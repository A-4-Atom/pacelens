import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { fetchMySessions } from "../api/shareClient.js";
import { useAuth } from "../auth/AuthContext.js";
import { AccountMenu } from "../components/AccountMenu.js";

export function ProfilePage() {
  const { authMode, user, isLoading, signOut, getAccessToken } = useAuth();

  const sessionsQuery = useQuery({
    queryKey: ["my-sessions", user?.id],
    queryFn: async () => {
      const token = await getAccessToken();
      if (!token) throw new Error("Missing authentication token");
      return fetchMySessions(token);
    },
    enabled: Boolean(user),
  });

  return (
    <div className="min-h-screen bg-slate-100 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <header className="border-b border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-3 px-4 py-3.5">
          <Link to="/" className="text-lg font-extrabold tracking-tight">
            Pace<span className="text-red-600 dark:text-red-500">Lens</span>
          </Link>
          <div className="flex flex-wrap items-center gap-2">
            <Link
              to="/"
              className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800"
            >
              Analyzer
            </Link>
            <AccountMenu />
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-2xl px-4 py-10">
        {isLoading ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
            Loading profile…
          </div>
        ) : !user ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center dark:border-slate-800 dark:bg-slate-900">
            <h1 className="text-lg font-bold">Profile</h1>
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
              {authMode === "none"
                ? "Account sign-in is not configured in this build."
                : "Sign in to view your account details and saved sessions."}
            </p>
            {authMode !== "none" && (
              <Link
                to="/login"
                className="mt-4 inline-block rounded-xl bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700"
              >
                Sign in
              </Link>
            )}
          </div>
        ) : (
          <section className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
            <h1 className="text-2xl font-extrabold tracking-tight">Profile</h1>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              Your PaceLens account details and shared session summary.
            </p>

            <dl className="mt-6 grid gap-3 sm:grid-cols-2">
              <div className="rounded-xl bg-slate-100 p-3.5 dark:bg-slate-950/70">
                <dt className="text-xs text-slate-500 dark:text-slate-400">Name</dt>
                <dd className="mt-1 text-sm font-semibold">{user.name ?? "—"}</dd>
              </div>
              <div className="rounded-xl bg-slate-100 p-3.5 dark:bg-slate-950/70">
                <dt className="text-xs text-slate-500 dark:text-slate-400">Email</dt>
                <dd className="mt-1 text-sm font-semibold">{user.email ?? "—"}</dd>
              </div>
              <div className="rounded-xl bg-slate-100 p-3.5 dark:bg-slate-950/70">
                <dt className="text-xs text-slate-500 dark:text-slate-400">Auth provider</dt>
                <dd className="mt-1 text-sm font-semibold capitalize">
                  {user.provider ?? authMode}
                </dd>
              </div>
              <div className="rounded-xl bg-slate-100 p-3.5 dark:bg-slate-950/70">
                <dt className="text-xs text-slate-500 dark:text-slate-400">Saved sessions</dt>
                <dd className="mt-1 text-sm font-semibold">
                  {sessionsQuery.isLoading ? "…" : (sessionsQuery.data?.sessions.length ?? 0)}
                </dd>
              </div>
            </dl>

            <div className="mt-4 rounded-xl bg-slate-50 px-3.5 py-2.5 text-xs text-slate-500 dark:bg-slate-950/40 dark:text-slate-400">
              Account ID: <code className="font-mono">{user.id}</code>
            </div>

            <div className="mt-6 flex flex-wrap items-center gap-3">
              <Link
                to="/sessions"
                className="rounded-xl bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700"
              >
                Open My sessions
              </Link>
              <button
                type="button"
                onClick={() => void signOut()}
                className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800"
              >
                Sign out
              </button>
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
