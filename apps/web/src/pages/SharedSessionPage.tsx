import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link, useNavigate, useParams } from "react-router-dom";
import { SessionHeader } from "@pacelens/ui";
import {
  deleteSharedSession,
  fetchProcessedSession,
  fetchPublicSessionSummary,
  getDeleteToken,
  isShareConfigured,
} from "../api/shareClient.js";
import { SessionViewer } from "../components/SessionViewer.js";

export function SharedSessionPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [deleted, setDeleted] = useState(false);

  const sessionId = id ?? "";
  const deleteToken = sessionId ? getDeleteToken(sessionId) : null;
  const configured = isShareConfigured();

  const summaryQuery = useQuery({
    queryKey: ["shared-summary", sessionId],
    queryFn: () => fetchPublicSessionSummary(sessionId),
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

  const deleteMutation = useMutation({
    mutationFn: async () => {
      if (!sessionId || !deleteToken) {
        throw new Error("Delete token not found in this browser.");
      }
      await deleteSharedSession(sessionId, deleteToken);
    },
    onSuccess: () => {
      setDeleted(true);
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

  return (
    <SessionViewer
      session={session}
      header={
        <SessionHeader
          ldName={`${session.meta.venue || "session"}.ld`}
          ldxName={session.meta.hasLdx ? "Beacons (.ldx)" : null}
          isSharedView
          canDelete={Boolean(deleteToken)}
          isDeleting={deleteMutation.isPending}
          onDelete={() => deleteMutation.mutate()}
          onNewSession={() => void navigate("/")}
        />
      }
      banner={
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
          <span>
            Unlisted share link · anyone with this URL can view it · expires automatically after 30
            days.
          </span>
          <div className="flex items-center gap-3">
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
