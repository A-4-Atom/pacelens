import { Link } from "react-router-dom";

export function GuidePage() {
  return (
    <div className="min-h-screen bg-slate-100 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <header className="border-b border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="mx-auto flex max-w-4xl items-center justify-between px-4 py-3.5">
          <Link to="/" className="text-lg font-extrabold tracking-tight">
            Pace<span className="text-red-600 dark:text-red-500">Lens</span>
          </Link>
          <Link
            to="/"
            className="text-sm font-medium text-red-600 hover:underline dark:text-red-400"
          >
            ← Back to drop zone
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-3xl px-4 py-10">
        <article className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
          <h1 className="text-2xl font-extrabold tracking-tight">
            How to record telemetry in Assetto Corsa Competizione
          </h1>
          <ol className="mt-5 list-decimal space-y-4 pl-5 text-sm leading-relaxed text-slate-700 dark:text-slate-300">
            <li>
              In ACC, go to <strong>Setup → Electronics</strong> for the car you are driving and
              increase <strong>Telemetry Laps</strong> from <code>0</code> (for example,{" "}
              <code>5</code> or <code>10</code>).
            </li>
            <li>
              Drive a stint on track. ACC writes MoTeC files automatically at the end of the session
              or when returning to the garage.
            </li>
            <li>
              Find your logs on Windows in{" "}
              <code className="rounded bg-slate-100 px-1.5 py-0.5 dark:bg-slate-800">
                Documents\Assetto Corsa Competizione\MoTeC
              </code>
              .
            </li>
            <li>
              Select both the <code>.ld</code> file and its matching <code>.ldx</code> file (the{" "}
              <code>.ldx</code> holds exact lap beacon timestamps) and drop them onto PaceLens.
            </li>
          </ol>
        </article>
      </main>
    </div>
  );
}
