import { createHash } from "node:crypto";
import type { AuthUser } from "@pacelens/core";
import { type JWTPayload, SignJWT, createRemoteJWKSet, jwtVerify } from "jose";

export class AuthError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AuthError";
  }
}

export interface AuthVerifier {
  verifyBearerToken(token: string): Promise<AuthUser>;
  signLocalToken?(email: string, name: string): Promise<{ token: string; user: AuthUser }>;
}

function readStringClaim(payload: JWTPayload, key: string): string | null {
  const val = payload[key];
  if (typeof val === "string" && val.trim().length > 0) return val.trim();
  if (Array.isArray(val) && typeof val[0] === "string" && val[0].trim().length > 0) {
    return val[0].trim();
  }
  return null;
}

export class NoopAuthVerifier implements AuthVerifier {
  verifyBearerToken(): Promise<AuthUser> {
    return Promise.reject(new AuthError("Authentication is not enabled on this server"));
  }
}

export class LocalJwtVerifier implements AuthVerifier {
  private readonly secret: Uint8Array;
  private readonly issuer = "pacelens-local";
  private readonly audience = "pacelens-api";

  constructor(secret: string) {
    this.secret = new TextEncoder().encode(secret);
  }

  async signLocalToken(email: string, name: string): Promise<{ token: string; user: AuthUser }> {
    const normalizedEmail = email.trim().toLowerCase();
    const idHash = createHash("sha256").update(normalizedEmail, "utf8").digest("hex").slice(0, 16);
    const user: AuthUser = {
      id: `local:${idHash}`,
      email: normalizedEmail,
      name: name.trim(),
      provider: "local",
    };

    const token = await new SignJWT({
      email: user.email,
      name: user.name,
      idp: user.provider,
    })
      .setProtectedHeader({ alg: "HS256" })
      .setSubject(user.id)
      .setIssuer(this.issuer)
      .setAudience(this.audience)
      .setIssuedAt()
      .setExpirationTime("7d")
      .sign(this.secret);

    return { token, user };
  }

  async verifyBearerToken(token: string): Promise<AuthUser> {
    try {
      const { payload } = await jwtVerify(token, this.secret, {
        issuer: this.issuer,
        audience: this.audience,
      });
      const id = payload.sub;
      if (!id) {
        throw new AuthError("Token missing subject claim");
      }
      return {
        id,
        email: readStringClaim(payload, "email"),
        name: readStringClaim(payload, "name"),
        provider: readStringClaim(payload, "idp") ?? "local",
      };
    } catch (err) {
      if (err instanceof AuthError) throw err;
      throw new AuthError("Invalid or expired authentication token");
    }
  }
}

interface OidcMetadata {
  issuer: string;
  jwks: ReturnType<typeof createRemoteJWKSet>;
}

export interface EntraVerifierOptions {
  authority: string;
  audience: string;
  jwksUri?: string;
  issuer?: string;
}

export class EntraJwtVerifier implements AuthVerifier {
  private readonly authority: string;
  private readonly audience: string;
  private readonly explicitJwksUri?: string;
  private readonly explicitIssuer?: string;
  private metadataPromise: Promise<OidcMetadata> | null = null;

  constructor(options: EntraVerifierOptions) {
    this.authority = options.authority.replace(/\/+$/, "");
    this.audience = options.audience;
    if (options.jwksUri) this.explicitJwksUri = options.jwksUri;
    if (options.issuer) this.explicitIssuer = options.issuer;
  }

  private async resolveMetadata(): Promise<OidcMetadata> {
    if (this.explicitJwksUri && this.explicitIssuer) {
      return {
        issuer: this.explicitIssuer,
        jwks: createRemoteJWKSet(new URL(this.explicitJwksUri)),
      };
    }

    const candidates = this.authority.endsWith("/v2.0")
      ? [`${this.authority}/.well-known/openid-configuration`]
      : [
          `${this.authority}/.well-known/openid-configuration`,
          `${this.authority}/v2.0/.well-known/openid-configuration`,
        ];

    let lastError: unknown;
    for (const discoveryUrl of candidates) {
      try {
        const res = await fetch(discoveryUrl);
        if (!res.ok) {
          lastError = new Error(`OIDC discovery ${discoveryUrl} returned ${res.status}`);
          continue;
        }
        const json = (await res.json()) as { issuer?: unknown; jwks_uri?: unknown };
        if (typeof json.issuer === "string" && typeof json.jwks_uri === "string") {
          return {
            issuer: this.explicitIssuer ?? json.issuer,
            jwks: createRemoteJWKSet(new URL(this.explicitJwksUri ?? json.jwks_uri)),
          };
        }
      } catch (err) {
        lastError = err;
      }
    }

    throw new AuthError(
      `Failed to load Entra OIDC configuration: ${lastError instanceof Error ? lastError.message : "unknown error"}`,
    );
  }

  private getMetadata(): Promise<OidcMetadata> {
    if (!this.metadataPromise) {
      this.metadataPromise = this.resolveMetadata().catch((err) => {
        this.metadataPromise = null;
        throw err;
      });
    }
    return this.metadataPromise;
  }

  async verifyBearerToken(token: string): Promise<AuthUser> {
    try {
      const { issuer, jwks } = await this.getMetadata();
      const isTemplatedIssuer = !this.explicitIssuer && /\{tenantid\}/i.test(issuer);
      const { payload } = await jwtVerify(token, jwks, {
        ...(isTemplatedIssuer ? {} : { issuer }),
        audience: this.audience,
      });
      if (isTemplatedIssuer) {
        const tid = readStringClaim(payload, "tid");
        if (
          !tid ||
          !/^[0-9a-z-]+$/i.test(tid) ||
          payload.iss !== issuer.replace(/\{tenantid\}/gi, tid)
        ) {
          throw new AuthError("Token issuer does not match tenant claim.");
        }
      }

      const oid = readStringClaim(payload, "oid");
      const sub = readStringClaim(payload, "sub");
      const id = oid ?? sub;
      if (!id) {
        throw new AuthError("Token missing user identifier");
      }

      return {
        id,
        email:
          readStringClaim(payload, "email") ??
          readStringClaim(payload, "emails") ??
          readStringClaim(payload, "preferred_username"),
        name: readStringClaim(payload, "name"),
        provider: readStringClaim(payload, "idp") ?? "entra",
      };
    } catch (err) {
      if (err instanceof AuthError) throw err;
      throw new AuthError("Invalid or expired authentication token");
    }
  }
}
