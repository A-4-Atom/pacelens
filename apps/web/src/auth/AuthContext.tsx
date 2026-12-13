import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { type AuthMode, type AuthUser, AuthUserSchema } from "@pacelens/core";
import type { IPublicClientApplication } from "@azure/msal-browser";
import { devLogin, fetchMe, getApiBaseUrl } from "../api/shareClient.js";

const LOCAL_AUTH_STORAGE_KEY = "pacelens:localAuth";

interface StoredLocalAuth {
  token: string;
  user: AuthUser;
}

export interface AuthState {
  authMode: AuthMode;
  user: AuthUser | null;
  isLoading: boolean;
  error: string | null;
  signInWithEntra: (isSignup?: boolean) => Promise<void>;
  signInLocal: (email: string, name: string) => Promise<void>;
  signOut: () => Promise<void>;
  getAccessToken: () => Promise<string | null>;
}

function getEntraConfig(): { clientId: string; authority: string; apiScope: string } | null {
  const clientId = import.meta.env.VITE_ENTRA_CLIENT_ID?.trim();
  const authority = import.meta.env.VITE_ENTRA_AUTHORITY?.trim();
  if (!clientId || !authority) return null;
  const apiScope = import.meta.env.VITE_ENTRA_API_SCOPE?.trim() || "";
  return { clientId, authority, apiScope };
}

export function resolveAuthMode(): AuthMode {
  if (getEntraConfig()) return "entra";
  const mode = import.meta.env.VITE_AUTH_MODE?.trim().toLowerCase();
  if (mode === "local" && getApiBaseUrl().length > 0) return "local";
  return "none";
}

function readStoredLocalAuth(): StoredLocalAuth | null {
  try {
    const raw = window.localStorage.getItem(LOCAL_AUTH_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { token?: unknown; user?: unknown };
    if (typeof parsed.token !== "string" || !parsed.token) return null;
    const user = AuthUserSchema.safeParse(parsed.user);
    if (!user.success) return null;
    return { token: parsed.token, user: user.data };
  } catch {
    return null;
  }
}

function saveStoredLocalAuth(auth: StoredLocalAuth | null): void {
  try {
    if (!auth) {
      window.localStorage.removeItem(LOCAL_AUTH_STORAGE_KEY);
    } else {
      window.localStorage.setItem(LOCAL_AUTH_STORAGE_KEY, JSON.stringify(auth));
    }
  } catch {
    // Ignore storage restrictions
  }
}

function userFromMsalAccount(
  claims: Record<string, unknown> | undefined,
  homeAccountId: string,
  username: string,
  name?: string,
): AuthUser {
  const oid = typeof claims?.oid === "string" ? claims.oid : null;
  const sub = typeof claims?.sub === "string" ? claims.sub : null;
  const emailClaim =
    typeof claims?.email === "string"
      ? claims.email
      : Array.isArray(claims?.emails) && typeof claims.emails[0] === "string"
        ? claims.emails[0]
        : username || null;
  const nameClaim = typeof claims?.name === "string" ? claims.name : name || null;
  const providerClaim = typeof claims?.idp === "string" ? claims.idp : "entra";

  return {
    id: oid ?? sub ?? homeAccountId,
    email: emailClaim,
    name: nameClaim,
    provider: providerClaim,
  };
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const authMode = resolveAuthMode();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [isLoading, setIsLoading] = useState(authMode !== "none");
  const [error, setError] = useState<string | null>(null);

  const msalRef = useRef<IPublicClientApplication | null>(null);
  const localTokenRef = useRef<string | null>(null);

  useEffect(() => {
    let active = true;

    async function init(): Promise<void> {
      if (authMode === "none") {
        setIsLoading(false);
        return;
      }

      if (authMode === "local") {
        const stored = readStoredLocalAuth();
        if (!stored) {
          if (active) setIsLoading(false);
          return;
        }
        try {
          const me = await fetchMe(stored.token);
          if (!active) return;
          localTokenRef.current = stored.token;
          setUser(me.user);
        } catch {
          saveStoredLocalAuth(null);
          localTokenRef.current = null;
          if (active) setUser(null);
        } finally {
          if (active) setIsLoading(false);
        }
        return;
      }

      const entra = getEntraConfig();
      if (!entra) {
        if (active) setIsLoading(false);
        return;
      }

      try {
        const { createStandardPublicClientApplication } = await import("@azure/msal-browser");
        const authorityHost = new URL(entra.authority).host;
        const msal = await createStandardPublicClientApplication({
          auth: {
            clientId: entra.clientId,
            authority: entra.authority,
            knownAuthorities: [authorityHost],
            redirectUri: `${window.location.origin}/login`,
          },
          cache: {
            cacheLocation: "localStorage",
          },
        });

        const redirectResult = await msal.handleRedirectPromise();
        const account =
          redirectResult?.account ?? msal.getActiveAccount() ?? msal.getAllAccounts()[0] ?? null;
        if (account) {
          msal.setActiveAccount(account);
        }

        if (!active) return;
        msalRef.current = msal;

        if (account) {
          setUser(
            userFromMsalAccount(
              account.idTokenClaims,
              account.homeAccountId,
              account.username,
              account.name,
            ),
          );
        }
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : "Failed to initialize Entra sign-in");
        }
      } finally {
        if (active) setIsLoading(false);
      }
    }

    void init();
    return () => {
      active = false;
    };
  }, [authMode]);

  const signInWithEntra = useCallback(async (isSignup = false) => {
    const entra = getEntraConfig();
    const msal = msalRef.current;
    if (!entra || !msal) {
      setError("Microsoft sign-in is not configured.");
      return;
    }
    setError(null);
    const scopes = entra.apiScope
      ? ["openid", "profile", "email", entra.apiScope]
      : ["openid", "profile", "email"];
    const authorityHost = new URL(entra.authority).host;
    const prompt = isSignup
      ? authorityHost.endsWith(".ciamlogin.com")
        ? "create"
        : "select_account"
      : undefined;
    await msal.loginRedirect({
      scopes,
      ...(prompt ? { prompt } : {}),
    });
  }, []);

  const signInLocal = useCallback(async (email: string, name: string) => {
    setError(null);
    const res = await devLogin(email, name);
    localTokenRef.current = res.token;
    saveStoredLocalAuth(res);
    setUser(res.user);
  }, []);

  const signOut = useCallback(async () => {
    setError(null);
    if (authMode === "local") {
      localTokenRef.current = null;
      saveStoredLocalAuth(null);
      setUser(null);
      return;
    }

    const msal = msalRef.current;
    if (msal) {
      const account = msal.getActiveAccount() ?? msal.getAllAccounts()[0] ?? undefined;
      setUser(null);
      await msal.logoutRedirect({
        ...(account ? { account } : {}),
        postLogoutRedirectUri: `${window.location.origin}/login`,
      });
    }
  }, [authMode]);

  const getAccessToken = useCallback(async (): Promise<string | null> => {
    if (authMode === "local") {
      return localTokenRef.current ?? readStoredLocalAuth()?.token ?? null;
    }
    if (authMode === "entra") {
      const entra = getEntraConfig();
      const msal = msalRef.current;
      if (!entra || !msal) return null;
      const account = msal.getActiveAccount() ?? msal.getAllAccounts()[0];
      if (!account) return null;

      const scopes = entra.apiScope ? [entra.apiScope] : ["openid", "profile", "email"];
      try {
        const result = await msal.acquireTokenSilent({ account, scopes });
        return entra.apiScope ? result.accessToken : result.idToken;
      } catch {
        return null;
      }
    }
    return null;
  }, [authMode]);

  return (
    <AuthContext.Provider
      value={{
        authMode,
        user,
        isLoading,
        error,
        signInWithEntra,
        signInLocal,
        signOut,
        getAccessToken,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used inside <AuthProvider>");
  }
  return ctx;
}
