import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "react-router-dom";
import { SessionHeader, type ShareStatus } from "@pacelens/ui";
import {
  createShareSession,
  fetchSessionStatus,
  isShareConfigured,
  saveDeleteToken,
  triggerLocalProcessor,
  uploadRawGzippedBlob,
} from "../api/shareClient.js";
import { useAuth } from "../auth/AuthContext.js";
import { AccountMenu } from "../components/AccountMenu.js";
import { SessionViewer } from "../components/SessionViewer.js";
import { useSession } from "../state/SessionContext.js";

const PROCESSING_TIMEOUT_MS = 90_000;

export function SessionPage() {
  const navigate = useNavigate();
  const { getAccessToken } = useAuth();
  const { session, ldName, ldxName, rawLdBuffer, rawLdxBuffer, warning, clearSession } =
    useSession();

  const [sharePhase, setSharePhase] = useState<ShareStatus>("idle");
  const [sharedSessionId, setSharedSessionId] = useState<string | null>(null);
  const [shareError, setShareError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [timedOut, setTimedOut] = useState(false);

  const isPolling = Boolean(sharedSessionId) && sharePhase === "processing" && !timedOut;

  const statusQuery = useQuery({
    queryKey: ["session-status", sharedSessionId],
    queryFn: () => fetchSessionStatus(sharedSessionId!),
    enabled: isPolling,
    retry: 2,
    refetchInterval: (query) => {
      const status = query.state.data?.status;
      if (status === "ready" || status === "failed" || timedOut) return false;
      return 1000;
    },
  });

  useEffect(() => {
    if (sharePhase !== "processing") return;
    const status = statusQuery.data?.status;
    if (status === "ready" || status === "failed") return;

    const timer = window.setTimeout(() => {
      setTimedOut(true);
      setSharePhase("failed");
      setShareError("Processing timed out. Please try sharing again.");
    }, PROCESSING_TIMEOUT_MS);

    return () => window.clearTimeout(timer);
  }, [sharePhase, statusQuery.data?.status]);

  useEffect(() => {
    if (sharePhase === "processing" && statusQuery.isError) {
      setSharePhase("failed");
      setShareError(
        statusQuery.error instanceof Error
          ? statusQuery.error.message
          : "Failed to check session processing status.",
      );
    }
  }, [sharePhase, statusQuery.isError, statusQuery.error]);

  const resolvedShareStatus: ShareStatus =
    sharePhase === "processing" && statusQuery.data?.status === "ready"
      ? "ready"
      : sharePhase === "processing" && statusQuery.data?.status === "failed"
        ? "failed"
        : sharePhase;

  const resolvedShareError =
    resolvedShareStatus === "failed"
      ? (statusQuery.data?.error ?? shareError ?? "Share failed")
      : shareError;

  const sharePath = sharedSessionId ? `/s/${sharedSessionId}` : null;
  const fullShareUrl =
    sharePath && typeof window !== "undefined"
      ? `${window.location.origin}${sharePath}`
      : sharePath;

  const handleShare = async () => {
    if (!rawLdBuffer) {
      setSharePhase("failed");
      setShareError("Raw telemetry bytes are no longer in memory.");
      return;
    }

    setSharePhase("uploading");
    setShareError(null);
    setCopied(false);
    setTimedOut(false);

    try {
      const hasLdx = Boolean(rawLdxBuffer);
      const accessToken = await getAccessToken();
      const created = await createShareSession(hasLdx, accessToken);
      saveDeleteToken(created.sessionId, created.deleteToken);

      // Upload .ldx first (if present) before .ld so Event Grid .ld.gz trigger finds it ready
      if (rawLdxBuffer && created.uploadUrls.ldx) {
        await uploadRawGzippedBlob(created.uploadUrls.ldx, rawLdxBuffer);
      }
      await uploadRawGzippedBlob(created.uploadUrls.ld, rawLdBuffer);

      setSharedSessionId(created.sessionId);
      setSharePhase("processing");
      await triggerLocalProcessor(created.sessionId);
    } catch (err) {
      setSharePhase("failed");
      setShareError(err instanceof Error ? err.message : "Failed to upload telemetry.");
    }
  };

  const handleCopyShareUrl = async () => {
    if (!fullShareUrl) return;
    try {
      await navigator.clipboard.writeText(fullShareUrl);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  if (!session) {
    return (
      <main className="flex min-h-screen flex-col items-center justify-center bg-slate-100 px-4 text-center text-slate-900 dark:bg-slate-950 dark:text-slate-100">
        <div className="max-w-md rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
          <h1 className="text-lg font-bold">No telemetry session loaded</h1>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
            Local sessions live in memory until you click Share. Drop your <code>.ld</code> and{" "}
            <code>.ldx</code> files on the home page to inspect a session.
          </p>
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

  return (
    <SessionViewer
      session={session}
      header={
        <SessionHeader
          ldName={ldName}
          ldxName={ldxName}
          shareAvailable={isShareConfigured() && Boolean(rawLdBuffer)}
          shareStatus={resolvedShareStatus}
          shareUrl={sharePath}
          shareError={resolvedShareError}
          copied={copied}
          onShare={() => void handleShare()}
          onCopyShareUrl={() => void handleCopyShareUrl()}
          onCompare={() => void navigate("/compare")}
          accountSlot={<AccountMenu />}
          onNewSession={() => {
            clearSession();
            void navigate("/");
          }}
        />
      }
      banner={
        warning ? (
          <div
            role="status"
            className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-xs font-medium text-amber-900 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-200"
          >
            {warning}
          </div>
        ) : undefined
      }
      footerExtra={
        <Link to="/privacy" className="underline hover:text-slate-800 dark:hover:text-slate-200">
          Privacy &amp; retention
        </Link>
      }
    />
  );
}
