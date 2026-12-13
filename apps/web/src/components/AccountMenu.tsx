import { Link } from "react-router-dom";
import { useAuth } from "../auth/AuthContext.js";

export function AccountMenu() {
  const { authMode, user, isLoading, signOut } = useAuth();

  if (authMode === "none") {
    return null;
  }

  if (isLoading) {
    return <span className="text-xs text-slate-400 dark:text-slate-500">Checking account…</span>;
  }

  if (!user) {
    return (
      <Link
        to="/login"
        className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800"
      >
        Sign in
      </Link>
    );
  }

  const label = user.name || user.email || "Account";

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Link
        to="/sessions"
        className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800"
      >
        My sessions
      </Link>
      <Link
        to="/profile"
        className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
      >
        {label}
      </Link>
      <button
        type="button"
        onClick={() => void signOut()}
        className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
      >
        Sign out
      </button>
    </div>
  );
}
