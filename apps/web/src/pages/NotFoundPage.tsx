import { Link } from "react-router-dom";

export function NotFoundPage() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-slate-100 px-4 text-center text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <h1 className="text-3xl font-extrabold">404</h1>
      <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">Page not found.</p>
      <Link
        to="/"
        className="mt-4 rounded-xl bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700"
      >
        Back to PaceLens
      </Link>
    </main>
  );
}
