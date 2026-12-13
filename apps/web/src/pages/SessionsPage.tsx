import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { formatLapTimeMs } from "@pacelens/ui";
import {
  claimSharedSession,
  deleteSharedSession,
  fetchMySessions,
  listStoredDeleteTokens,
  removeDeleteToken,
} from "../api/shareClient.js";
import { useAuth } from "../auth/AuthContext.js";
import { AccountMenu } from "../components/AccountMenu.js";

export function SessionsPage() {
  const queryClient = useQueryClient();
  const { authMode, user, isLoading: authLoading, getAccessToken } = useAuth();
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [storedVersion, setStoredVersion] = useState(0);

  const sessionsQuery = useQuery({
    queryKey: ["my-sessions", user?.id],
    queryFn: async () => {
      const token = await getAccessToken();
      if (!token) throw new Error("Missing authentication token");
      return fetchMySessions(token);
    },
    enabled: Boolean(user),
  });

  const storedTokens = useMemo(() => {
    void storedVersion;
    return listStoredDeleteTokens();
  }, [storedVersion]);

  const ownedIds = useMemo(() => {
    return new Set((sessionsQuery.data?.sessions ?? []).map((s) => s.id));
  }, [sessionsQuery.data]);

  const unclaimedLocal = useMemo(
    () => storedTokens.filter((entry) => !ownedIds.has(entry.sessionId)),
    [storedTokens, ownedIds],
  );

  const claimAllMutation = useMutation({
    mutationFn: async () => {
      const token = await getAccessToken();
      if (!token) throw new Error("Missing authentication token");
      for (const entry of unclaimedLocal) {
        try {
          await claimSharedSession(entry.sessionId, entry.deleteToken, token);
        } catch (err) {
          const msg = err instanceof Error ? err.message : "";
          // Drop stale local tokens for sessions that expired or were already deleted
          if (/not found|404/i.test(msg)) {
            removeDeleteToken(entry.sessionId);
          }
        }
      }
    },
    onSuccess: async () => {
      setStoredVersion((v) => v + 1);
      await queryClient.invalidateQueries({ queryKey: ["my-sessions"] });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (sessionId: string) => {
      const token = await getAccessToken();
      if (!token) throw new Error("Missing authentication token");
      await deleteSharedSession(sessionId, null, token);
    },
    onSuccess: async () => {
      setStoredVersion((v) => v + 1);
      await queryClient.invalidateQueries({ queryKey: ["my-sessions"] });
    },
  });

  const handleCopy = async (sessionId: string) => {
    const url = `${window.location.origin}/s/${sessionId}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedId(sessionId);
    } catch {
      setCopiedId(null);
    }
  };

  return (
    <div className="min-h-screen bg-slate-100 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <header className="border-b border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-3.5">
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

      <main className="mx-auto max-w-5xl px-4 py-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-extrabold tracking-tight">My sessions</h1>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              Shared telemetry logs saved to your account (30-day retention).
            </p>
          </div>
          <Link
            to="/"
            className="rounded-xl bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700"
          >
            ＋ Upload new telemetry
          </Link>
        </div>

        {authLoading ? (
          <div className="mt-8 rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
            Checking sign-in status…
          </div>
        ) : !user ? (
          <div className="mt-8 rounded-2xl border border-slate-200 bg-white p-6 text-center dark:border-slate-800 dark:bg-slate-900">
            <h2 className="text-base font-bold">Sign in to view your sessions</h2>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              {authMode === "none"
                ? "Account sign-in is not enabled in this build."
                : "Sign in to list, claim, and manage your shared telemetry links across devices."}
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
          <div className="mt-6 space-y-4">
            {unclaimedLocal.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-200">
                <span>
                  Found {unclaimedLocal.length} anonymous shared{" "}
                  {unclaimedLocal.length === 1 ? "session" : "sessions"} created in this browser.
                </span>
                <button
                  type="button"
                  disabled={claimAllMutation.isPending}
                  onClick={() => claimAllMutation.mutate()}
                  className="rounded-lg bg-amber-700 px-3 py-1.5 font-semibold text-white hover:bg-amber-800 disabled:opacity-60"
                >
                  {claimAllMutation.isPending ? "Claiming…" : "Claim to my account"}
                </button>
              </div>
            )}

            {sessionsQuery.isLoading ? (
              <div className="rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
                Loading your shared sessions…
              </div>
            ) : sessionsQuery.isError ? (
              <div
                role="alert"
                className="rounded-2xl border border-red-300 bg-red-50 p-4 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/60 dark:text-red-200"
              >
                {sessionsQuery.error instanceof Error
                  ? sessionsQuery.error.message
                  : "Failed to load sessions"}
              </div>
            ) : (sessionsQuery.data?.sessions.length ?? 0) === 0 ? (
              <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center dark:border-slate-800 dark:bg-slate-900">
                <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                  No saved sessions yet.
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Drop a telemetry log on the home page and click <strong>Share</strong> while
                  signed in.
                </p>
              </div>
            ) : (
              <div className="grid gap-3">
                {sessionsQuery.data?.sessions.map((item) => (
                  <div
                    key={item.id}
                    data-session-id={item.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <Link
                          to={`/s/${item.id}`}
                          className="text-base font-bold text-slate-900 hover:underline dark:text-slate-100"
                        >
                          {item.meta
                            ? `${item.meta.venue} · ${item.meta.vehicle}`
                            : `Session ${item.id.slice(0, 8)}`}
                        </Link>
                        <span className="rounded-full border border-slate-200 px-2 py-0.5 text-[11px] font-medium capitalize text-slate-600 dark:border-slate-700 dark:text-slate-300">
                          {item.status}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                        {item.stats
                          ? `Best ${formatLapTimeMs(item.stats.bestLapTimeMs)} · ${item.stats.timedLapCount} timed ${item.stats.timedLapCount === 1 ? "lap" : "laps"} · `
                          : ""}
                        Shared {new Date(item.createdAt).toLocaleString()}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        to={`/s/${item.id}`}
                        className="rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-700"
                      >
                        Open
                      </Link>
                      <button
                        type="button"
                        onClick={() => void handleCopy(item.id)}
                        className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                      >
                        {copiedId === item.id ? "Copied" : "Copy link"}
                      </button>
                      <button
                        type="button"
                        disabled={deleteMutation.isPending}
                        onClick={() => deleteMutation.mutate(item.id)}
                        className="rounded-lg border border-red-300 bg-white px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50 disabled:opacity-60 dark:border-red-900 dark:bg-slate-900 dark:text-red-400 dark:hover:bg-red-950/40"
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
