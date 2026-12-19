import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useParams } from "react-router-dom";
import { SessionHeader } from "@pacelens/ui";
import {
  claimSharedSession,
  deleteSharedSession,
  fetchProcessedSession,
  fetchPublicSessionSummary,
  getDeleteToken,
  isShareConfigured,
} from "../api/shareClient.js";
import { useAuth } from "../auth/AuthContext.js";
import { AccountMenu } from "../components/AccountMenu.js";
import { SessionViewer } from "../components/SessionViewer.js";

export function SharedSessionPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { user, getAccessToken } = useAuth();
  const [deleted, setDeleted] = useState(false);

  useEffect(() => {
    const meta = document.createElement("meta");
    meta.name = "robots";
    meta.content = "noindex, nofollow";
    document.head.appendChild(meta);
    return () => {
      meta.remove();
    };
  }, []);

  const sessionId = id ?? "";
  const deleteToken = sessionId ? getDeleteToken(sessionId) : null;
  const configured = isShareConfigured();

  const summaryQuery = useQuery({
    queryKey: ["shared-summary", sessionId, user?.id ?? "anon"],
    queryFn: async () => {
      const token = await getAccessToken();
      return fetchPublicSessionSummary(sessionId, token);
    },
    enabled: configured && Boolean(sessionId) && !deleted,
    retry: false,
    refetchInterval: (query) => {
      const status = query.state.data?.status;
      if (status === "uploading" || status === "processing") return 1000;
      return false;
    },
  });

  const dataQuery = useQuery({
    queryKey: ["shared-data", sessionId],
    queryFn: () => fetchProcessedSession(sessionId),
    enabled: configured && Boolean(sessionId) && summaryQuery.data?.status === "ready" && !deleted,
    retry: 1,
  });

  const claimMutation = useMutation({
    mutationFn: async () => {
      const token = await getAccessToken();
      if (!token || !deleteToken || !sessionId) {
        throw new Error("Sign in with a local delete token to save this session.");
      }
      return claimSharedSession(sessionId, deleteToken, token);
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["shared-summary", sessionId] }),
        queryClient.invalidateQueries({ queryKey: ["my-sessions"] }),
      ]);
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async () => {
      const token = await getAccessToken();
      if (!sessionId || (!deleteToken && !token)) {
        throw new Error("Delete token or owner account required.");
      }
      await deleteSharedSession(sessionId, deleteToken, token);
    },
    onSuccess: async () => {
      setDeleted(true);
      await queryClient.invalidateQueries({ queryKey: ["my-sessions"] });
    },
  });

  if (!configured) {
    return (
      <StatusScreen
        title="Share viewer not configured"
        body="This deployment does not have VITE_API_BASE_URL configured for shared sessions."
      />
    );
  }

  if (deleted) {
    return (
      <StatusScreen
        title="Session deleted"
        body="This shared telemetry session and its stored files have been permanently removed."
      />
    );
  }

  if (summaryQuery.isLoading) {
    return (
      <StatusScreen
        title="Loading shared session…"
        body="Fetching session metadata from PaceLens."
      />
    );
  }

  if (summaryQuery.isError) {
    return (
      <StatusScreen
        title="Shared session not found"
        body={
          summaryQuery.error instanceof Error
            ? summaryQuery.error.message
            : "This share link may have expired (links expire after 30 days) or been deleted."
        }
      />
    );
  }

  const summary = summaryQuery.data;
  if (!summary) {
    return <StatusScreen title="Shared session not found" body="No session data available." />;
  }

  if (summary.status === "uploading" || summary.status === "processing") {
    return (
      <StatusScreen
        title={summary.status === "uploading" ? "Uploading telemetry…" : "Processing telemetry…"}
        body="Your telemetry is being analyzed on the server. This page updates automatically."
      />
    );
  }

  if (summary.status === "failed") {
    return (
      <StatusScreen
        title="Processing failed"
        body={summary.error ?? "This telemetry recording could not be processed."}
      />
    );
  }

  if (dataQuery.isLoading) {
    return (
      <StatusScreen
        title="Downloading traces…"
        body="Loading processed track outline and lap telemetry."
      />
    );
  }

  if (dataQuery.isError || !dataQuery.data) {
    return (
      <StatusScreen
        title="Could not load session traces"
        body={
          dataQuery.error instanceof Error
            ? dataQuery.error.message
            : "Failed to fetch processed session payload."
        }
      />
    );
  }

  const session = dataQuery.data;
  const canDelete = Boolean(deleteToken || summary.isOwner);
  const canClaim = Boolean(user && deleteToken && summary.hasOwner === false);

  return (
    <SessionViewer
      session={session}
      header={
        <SessionHeader
          ldName={`${session.meta.venue || "session"}.ld`}
          ldxName={session.meta.hasLdx ? "Beacons (.ldx)" : null}
          isSharedView
          canDelete={canDelete}
          isDeleting={deleteMutation.isPending}
          onDelete={() => deleteMutation.mutate()}
          onCompare={() => void navigate(`/compare?a=${sessionId}`)}
          accountSlot={<AccountMenu />}
          onNewSession={() => void navigate("/")}
        />
      }
      banner={
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
          <span>
            Unlisted share link · anyone with this URL can view it · expires automatically after 30
            days.
          </span>
          <div className="flex flex-wrap items-center gap-3">
            {canClaim && (
              <button
                type="button"
                disabled={claimMutation.isPending}
                onClick={() => claimMutation.mutate()}
                className="rounded-lg bg-red-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-red-700 disabled:opacity-60"
              >
                {claimMutation.isPending ? "Saving…" : "Save to My sessions"}
              </button>
            )}
            {claimMutation.isError && (
              <span role="alert" className="font-medium text-red-600 dark:text-red-400">
                {claimMutation.error instanceof Error
                  ? claimMutation.error.message
                  : "Failed to claim session"}
              </span>
            )}
            {deleteMutation.isError && (
              <span role="alert" className="font-medium text-red-600 dark:text-red-400">
                {deleteMutation.error instanceof Error
                  ? deleteMutation.error.message
                  : "Delete failed"}
              </span>
            )}
            <Link
              to="/privacy"
              className="font-medium underline hover:text-slate-900 dark:hover:text-white"
            >
              Privacy
            </Link>
          </div>
        </div>
      }
      footerExtra={
        <Link to="/privacy" className="underline hover:text-slate-800 dark:hover:text-slate-200">
          Privacy &amp; retention
        </Link>
      }
    />
  );
}

function StatusScreen({ title, body }: { title: string; body: string }) {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-slate-100 px-4 text-center text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <div className="max-w-md rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
        <h1 className="text-lg font-bold">{title}</h1>
        <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">{body}</p>
        <Link
          to="/"
          className="mt-4 inline-block rounded-xl bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700"
        >
          Back to Home
        </Link>
      </div>
    </main>
  );
}
