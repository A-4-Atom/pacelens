import { createContext, type ReactNode, useCallback, useContext, useRef, useState } from "react";
import type { Session } from "@pacelens/core";
import { loadSampleTelemetryFiles } from "../sample/sampleSessionFiles.js";
import type { WorkerRequest, WorkerResponse } from "../worker/telemetry.worker.js";

export interface ParsedTelemetryUpload {
  session: Session;
  ldName: string;
  ldxName: string | null;
  ldBuffer: ArrayBuffer;
  ldxBuffer: ArrayBuffer | null;
  warning: string | null;
}

export interface SessionState {
  session: Session | null;
  ldName: string;
  ldxName: string | null;
  rawLdBuffer: ArrayBuffer | null;
  rawLdxBuffer: ArrayBuffer | null;
  isParsing: boolean;
  error: string | null;
  warning: string | null;
  parseFiles: (files: FileList | File[]) => Promise<ParsedTelemetryUpload>;
  parseSample: () => Promise<ParsedTelemetryUpload>;
  loadFileList: (files: FileList | File[]) => Promise<boolean>;
  loadSampleSession: () => Promise<boolean>;
  clearSession: () => void;
}

function getTelemetryStem(fileName: string): string {
  return fileName.replace(/\.(ldx?|ldz)$/i, "").toLowerCase();
}

const SessionContext = createContext<SessionState | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [ldName, setLdName] = useState<string>("");
  const [ldxName, setLdxName] = useState<string | null>(null);
  const [rawLdBuffer, setRawLdBuffer] = useState<ArrayBuffer | null>(null);
  const [rawLdxBuffer, setRawLdxBuffer] = useState<ArrayBuffer | null>(null);
  const [isParsing, setIsParsing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(null);

  const workerRef = useRef<Worker | null>(null);
  const requestIdRef = useRef(0);

  const runInWorker = useCallback(
    (ldBuffer: ArrayBuffer, ldxBuffer: ArrayBuffer | null): Promise<Session> => {
      if (!workerRef.current) {
        workerRef.current = new Worker(new URL("../worker/telemetry.worker.ts", import.meta.url), {
          type: "module",
        });
      }
      const worker = workerRef.current;
      const id = ++requestIdRef.current;

      // Clone buffers before transferring so raw bytes remain available if the user clicks Share
      const ldTransfer = ldBuffer.slice(0);
      const ldxTransfer = ldxBuffer ? ldxBuffer.slice(0) : null;

      return new Promise<Session>((resolve, reject) => {
        const handleMessage = (event: MessageEvent<WorkerResponse>) => {
          if (event.data.id !== id) return;
          cleanup();
          if (event.data.ok) {
            resolve(event.data.session);
          } else {
            reject(new Error(event.data.error));
          }
        };

        const handleError = (ev: ErrorEvent) => {
          cleanup();
          reject(new Error(ev.message || "Telemetry worker failed"));
        };

        const cleanup = () => {
          worker.removeEventListener("message", handleMessage);
          worker.removeEventListener("error", handleError);
        };

        worker.addEventListener("message", handleMessage);
        worker.addEventListener("error", handleError);

        const transfer: Transferable[] = [ldTransfer];
        if (ldxTransfer) transfer.push(ldxTransfer);
        const req: WorkerRequest = { id, ldBuffer: ldTransfer, ldxBuffer: ldxTransfer };
        worker.postMessage(req, { transfer });
      });
    },
    [],
  );

  const parseFiles = useCallback(
    async (inputFiles: FileList | File[]): Promise<ParsedTelemetryUpload> => {
      const files = Array.from(inputFiles);
      const ldFile = files.find((f) => f.name.toLowerCase().endsWith(".ld"));
      const ldxFile = files.find((f) => f.name.toLowerCase().endsWith(".ldx"));

      if (!ldFile) {
        throw new Error(
          "Please drop a MoTeC .ld telemetry file (and optionally its matching .ldx file).",
        );
      }

      const [ldBuffer, ldxBuffer] = await Promise.all([
        ldFile.arrayBuffer(),
        ldxFile ? ldxFile.arrayBuffer() : Promise.resolve(null),
      ]);
      const parsed = await runInWorker(ldBuffer, ldxBuffer);
      const warnings: string[] = [];
      if (ldxFile && getTelemetryStem(ldFile.name) !== getTelemetryStem(ldxFile.name)) {
        warnings.push(
          `Selected files have different names (${ldFile.name} vs ${ldxFile.name}); verify they belong to the same session.`,
        );
      }
      if (ldxFile && !parsed.meta.hasLdx) {
        warnings.push(
          `No valid lap beacons from ${ldxFile.name} matched this .ld recording; approximate yaw-based laps were used instead.`,
        );
      }

      return {
        session: parsed,
        ldName: ldFile.name,
        ldxName: parsed.meta.hasLdx ? (ldxFile?.name ?? null) : null,
        ldBuffer,
        ldxBuffer,
        warning: warnings.length > 0 ? warnings.join(" ") : null,
      };
    },
    [runInWorker],
  );

  const parseSample = useCallback(async (): Promise<ParsedTelemetryUpload> => {
    const sample = await loadSampleTelemetryFiles();
    const parsed = await runInWorker(sample.ldBuffer, sample.ldxBuffer);
    return {
      session: parsed,
      ldName: sample.ldName,
      ldxName: sample.ldxName,
      ldBuffer: sample.ldBuffer,
      ldxBuffer: sample.ldxBuffer,
      warning: null,
    };
  }, [runInWorker]);

  const loadFileList = useCallback(
    async (inputFiles: FileList | File[]): Promise<boolean> => {
      setIsParsing(true);
      setError(null);
      setWarning(null);

      try {
        const result = await parseFiles(inputFiles);
        setSession(result.session);
        setLdName(result.ldName);
        setLdxName(result.ldxName);
        setRawLdBuffer(result.ldBuffer);
        setRawLdxBuffer(result.ldxBuffer);
        setWarning(result.warning);
        return true;
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to parse telemetry files.");
        return false;
      } finally {
        setIsParsing(false);
      }
    },
    [parseFiles],
  );

  const loadSampleSession = useCallback(async (): Promise<boolean> => {
    setIsParsing(true);
    setError(null);
    setWarning(null);
    try {
      const result = await parseSample();
      setSession(result.session);
      setLdName(result.ldName);
      setLdxName(result.ldxName);
      setRawLdBuffer(result.ldBuffer);
      setRawLdxBuffer(result.ldxBuffer);
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load sample session.");
      return false;
    } finally {
      setIsParsing(false);
    }
  }, [parseSample]);

  const clearSession = useCallback(() => {
    setSession(null);
    setLdName("");
    setLdxName(null);
    setRawLdBuffer(null);
    setRawLdxBuffer(null);
    setError(null);
    setWarning(null);
  }, []);

  return (
    <SessionContext.Provider
      value={{
        session,
        ldName,
        ldxName,
        rawLdBuffer,
        rawLdxBuffer,
        isParsing,
        error,
        warning,
        parseFiles,
        parseSample,
        loadFileList,
        loadSampleSession,
        clearSession,
      }}
    >
      {children}
    </SessionContext.Provider>
  );
}

export function useSession(): SessionState {
  const ctx = useContext(SessionContext);
  if (!ctx) {
    throw new Error("useSession must be used inside <SessionProvider>");
  }
  return ctx;
}
