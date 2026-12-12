import { Link } from "react-router-dom";

export function PrivacyPage() {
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

      <main className="mx-auto max-w-3xl px-4 py-10">
        <article className="rounded-2xl border border-slate-200 bg-white p-6 sm:p-8 dark:border-slate-800 dark:bg-slate-900">
          <h1 className="text-2xl font-extrabold tracking-tight">Privacy &amp; Data Retention</h1>
          <p className="mt-3 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
            PaceLens is designed to keep your Assetto Corsa Competizione telemetry under your
            control.
          </p>

          <section className="mt-6 space-y-4 text-sm leading-relaxed text-slate-700 dark:text-slate-300">
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                1. Local-only analysis by default
              </h2>
              <p className="mt-1">
                When you drop <code>.ld</code> and <code>.ldx</code> files on the home page, parsing
                and analysis happen completely inside a Web Worker in your browser. Nothing is
                uploaded until you explicitly click <strong>Share</strong>.
              </p>
            </div>

            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                2. Unlisted share links
              </h2>
              <p className="mt-1">
                Shared sessions receive an unguessable 128-bit random UUIDv4 URL (
                <code>/s/&lt;id&gt;</code>). Links are unlisted and not indexed or listed publicly,
                but anyone with the link can view the shared telemetry.
              </p>
            </div>

            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                3. 30-day automatic expiry &amp; immediate deletion
              </h2>
              <p className="mt-1">
                Shared session metadata and raw/processed blobs expire automatically after{" "}
                <strong>30 days</strong>. Your browser also stores a one-time delete token in{" "}
                <code>localStorage</code> so you can immediately delete the session and all
                associated blobs from the shared page at any time.
              </p>
            </div>

            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                4. Minimal telemetry &amp; no third-party tracking
              </h2>
              <p className="mt-1">
                PaceLens stores only the telemetry summary and distance-resampled trace arrays
                needed to render your session, with no advertising trackers or third-party cookies.
              </p>
            </div>
          </section>
        </article>
      </main>
    </div>
  );
}
