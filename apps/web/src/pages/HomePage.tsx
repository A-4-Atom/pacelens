import { type ChangeEvent, type DragEvent, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { AccountMenu } from "../components/AccountMenu.js";
import { useSession } from "../state/SessionContext.js";

export function HomePage() {
  const navigate = useNavigate();
  const { loadFileList, loadSampleSession, isParsing, error } = useSession();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);

  const handleFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const ok = await loadFileList(files);
    if (ok) {
      void navigate("/session");
    }
  };

  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    void handleFiles(e.dataTransfer.files);
  };

  const onFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    void handleFiles(e.target.files);
  };

  const onTrySample = async () => {
    const ok = await loadSampleSession();
    if (ok) {
      void navigate("/session");
    }
  };

  return (
    <div className="min-h-screen bg-slate-100 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <header className="border-b border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="mx-auto flex max-w-4xl items-center justify-between px-4 py-3.5">
          <Link to="/" className="text-lg font-extrabold tracking-tight">
            Pace<span className="text-red-600 dark:text-red-500">Lens</span>
          </Link>
          <nav className="flex flex-wrap items-center gap-3 text-sm text-slate-600 dark:text-slate-300">
            <Link to="/compare" className="hover:text-slate-900 dark:hover:text-white">
              Compare
            </Link>
            <Link
              to="/help/record-acc-telemetry"
              className="hover:text-slate-900 dark:hover:text-white"
            >
              Recording guide
            </Link>
            <AccountMenu />
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-3xl px-4 py-12">
        <div className="text-center">
          <h1 className="text-3xl font-extrabold tracking-tight sm:text-4xl">
            See where you lose time. In seconds.
          </h1>
          <p className="mt-3 text-base text-slate-600 dark:text-slate-400">
            Drop your Assetto Corsa Competizione MoTeC <code>.ld</code> and <code>.ldx</code> files
            to inspect laps, track map playback, traces, and braking zones — no MoTeC i2 setup.
          </p>
        </div>

        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
          className={`mt-8 rounded-2xl border-2 border-dashed p-10 text-center transition-colors ${
            dragging
              ? "border-red-500 bg-red-50/70 dark:bg-red-950/30"
              : "border-slate-300 bg-white dark:border-slate-700 dark:bg-slate-900"
          }`}
        >
          <p className="text-base font-semibold">
            {isParsing ? "Parsing telemetry in Web Worker…" : "Drop your .ld and .ldx files here"}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Select both files together (or just the <code>.ld</code> file for approximate laps)
          </p>
          <input
            ref={fileInputRef}
            type="file"
            accept=".ld,.ldx"
            multiple
            onChange={onFileChange}
            className="hidden"
          />
          <div className="mt-5 flex flex-wrap justify-center gap-3">
            <button
              type="button"
              disabled={isParsing}
              onClick={() => fileInputRef.current?.click()}
              className="rounded-xl bg-red-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-60"
            >
              Choose files
            </button>
            <button
              type="button"
              disabled={isParsing}
              onClick={() => void onTrySample()}
              className="rounded-xl border border-slate-300 bg-white px-5 py-2.5 text-sm font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
            >
              Try a sample session
            </button>
          </div>
          <p className="mt-4 text-xs text-slate-500 dark:text-slate-400">
            Files stay in your browser until you click Share.{" "}
            <Link
              to="/privacy"
              className="underline hover:text-slate-700 dark:hover:text-slate-200"
            >
              Privacy &amp; retention
            </Link>
          </p>
        </div>

        {error && (
          <div
            role="alert"
            className="mt-4 rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/60 dark:text-red-200"
          >
            {error}
          </div>
        )}

        <section className="mt-10 grid gap-4 sm:grid-cols-3">
          <StepCard
            step="1"
            title="Record in ACC"
            body="Enable telemetry laps under Setup → Electronics before heading out."
          />
          <StepCard
            step="2"
            title="Drop your files"
            body="Open Documents\\Assetto Corsa Competizione\\MoTeC and drop .ld + .ldx."
          />
          <StepCard
            step="3"
            title="See your laps"
            body="Scrub the track map, compare speed/inputs vs your best lap, and spot time loss."
          />
        </section>

        <p className="mt-6 text-center text-sm text-slate-600 dark:text-slate-400">
          Not sure how to record telemetry?{" "}
          <Link
            to="/help/record-acc-telemetry"
            className="font-semibold text-red-600 hover:underline dark:text-red-400"
          >
            Read the ACC recording guide →
          </Link>
        </p>
      </main>
    </div>
  );
}

function StepCard({ step, title, body }: { step: string; title: string; body: string }) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
      <div className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-red-600 text-xs font-bold text-white">
        {step}
      </div>
      <h2 className="mt-2 text-sm font-bold">{title}</h2>
      <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">{body}</p>
    </div>
  );
}
