import type { AuthMode } from "@pacelens/core";
import { z } from "zod";

const DEFAULT_AZURITE_CONNECTION_STRING =
  "DefaultEndpointsProtocol=http;AccountName=devstoreaccount1;AccountKey=Eby8vdM02xNOcqFlqUwJPLlmEtlCDXJ1OUzFT50uSRZ6IFsuFq2UVErCz4I6tq/K1SZFPTOtr/KBHBeksoGMGw==;BlobEndpoint=http://127.0.0.1:10000/devstoreaccount1;";

const DEFAULT_LOCAL_AUTH_SECRET = "pacelens-local-dev-secret-not-for-production";

const EnvSchema = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  HOST: z.string().min(1).default("0.0.0.0"),
  PACELENS_STORAGE: z.enum(["local", "azure"]).default("local"),
  PACELENS_AUTH: z.enum(["none", "local", "entra"]).optional(),
  CORS_ORIGIN: z
    .string()
    .default(
      "http://localhost:5173,http://127.0.0.1:5173,http://localhost:4173,http://127.0.0.1:4173",
    ),
  AZURE_STORAGE_ACCOUNT_NAME: z.string().optional(),
  AZURE_STORAGE_CONNECTION_STRING: z.string().optional(),
  AZURE_STORAGE_PUBLIC_BLOB_ENDPOINT: z.string().optional(),
  AZURE_STORAGE_RAW_CONTAINER: z.string().min(1).default("raw"),
  AZURE_STORAGE_PROCESSED_CONTAINER: z.string().min(1).default("processed"),
  AZURE_STORAGE_LOCAL_SESSIONS_CONTAINER: z.string().min(1).default("local-sessions"),
  COSMOS_ENDPOINT: z.string().optional(),
  COSMOS_DATABASE: z.string().min(1).default("pacelens"),
  COSMOS_CONTAINER: z.string().min(1).default("sessions"),
  LOCAL_PROCESSOR_URL: z.string().url().default("http://127.0.0.1:7071"),
  RATE_LIMIT_CREATE_MAX: z.coerce.number().int().positive().default(30),
  RATE_LIMIT_STATUS_MAX: z.coerce.number().int().positive().default(180),
  ENTRA_AUTHORITY: z.string().optional(),
  ENTRA_CLIENT_ID: z.string().optional(),
  ENTRA_AUDIENCE: z.string().optional(),
  LOCAL_AUTH_SECRET: z.string().optional(),
});

export interface ApiConfig {
  port: number;
  host: string;
  storageMode: "local" | "azure";
  authMode: AuthMode;
  corsOrigins: string[];
  storageAccountName?: string;
  storageConnectionString?: string;
  publicBlobEndpoint?: string;
  rawContainer: string;
  processedContainer: string;
  localSessionsContainer: string;
  cosmosEndpoint?: string;
  cosmosDatabase: string;
  cosmosContainer: string;
  localProcessorUrl: string;
  rateLimitCreateMax: number;
  rateLimitStatusMax: number;
  entraAuthority?: string;
  entraClientId?: string;
  entraAudience?: string;
  localAuthSecret?: string;
}

export function loadApiConfig(env: NodeJS.ProcessEnv = process.env): ApiConfig {
  const parsed = EnvSchema.parse(env);

  if (parsed.PACELENS_STORAGE === "azure") {
    if (!parsed.AZURE_STORAGE_ACCOUNT_NAME) {
      throw new Error("AZURE_STORAGE_ACCOUNT_NAME is required when PACELENS_STORAGE=azure");
    }
    if (!parsed.COSMOS_ENDPOINT) {
      throw new Error("COSMOS_ENDPOINT is required when PACELENS_STORAGE=azure");
    }
  }

  const resolvedAuthMode: AuthMode =
    parsed.PACELENS_AUTH ??
    (parsed.PACELENS_STORAGE === "local"
      ? "local"
      : parsed.ENTRA_AUTHORITY && parsed.ENTRA_CLIENT_ID
        ? "entra"
        : "none");

  if (resolvedAuthMode === "entra") {
    if (!parsed.ENTRA_AUTHORITY) {
      throw new Error("ENTRA_AUTHORITY is required when PACELENS_AUTH=entra");
    }
    if (!parsed.ENTRA_CLIENT_ID && !parsed.ENTRA_AUDIENCE) {
      throw new Error("ENTRA_CLIENT_ID or ENTRA_AUDIENCE is required when PACELENS_AUTH=entra");
    }
  }

  const entraAudience = parsed.ENTRA_AUDIENCE || parsed.ENTRA_CLIENT_ID;

  return {
    port: parsed.PORT,
    host: parsed.HOST,
    storageMode: parsed.PACELENS_STORAGE,
    authMode: resolvedAuthMode,
    corsOrigins: parsed.CORS_ORIGIN.split(",")
      .map((s) => s.trim())
      .filter(Boolean),
    ...(parsed.AZURE_STORAGE_ACCOUNT_NAME
      ? { storageAccountName: parsed.AZURE_STORAGE_ACCOUNT_NAME }
      : {}),
    ...(parsed.PACELENS_STORAGE === "local"
      ? {
          storageConnectionString:
            parsed.AZURE_STORAGE_CONNECTION_STRING || DEFAULT_AZURITE_CONNECTION_STRING,
        }
      : {}),
    ...(parsed.AZURE_STORAGE_PUBLIC_BLOB_ENDPOINT
      ? { publicBlobEndpoint: parsed.AZURE_STORAGE_PUBLIC_BLOB_ENDPOINT }
      : {}),
    rawContainer: parsed.AZURE_STORAGE_RAW_CONTAINER,
    processedContainer: parsed.AZURE_STORAGE_PROCESSED_CONTAINER,
    localSessionsContainer: parsed.AZURE_STORAGE_LOCAL_SESSIONS_CONTAINER,
    ...(parsed.COSMOS_ENDPOINT ? { cosmosEndpoint: parsed.COSMOS_ENDPOINT } : {}),
    cosmosDatabase: parsed.COSMOS_DATABASE,
    cosmosContainer: parsed.COSMOS_CONTAINER,
    localProcessorUrl: parsed.LOCAL_PROCESSOR_URL,
    rateLimitCreateMax: parsed.RATE_LIMIT_CREATE_MAX,
    rateLimitStatusMax: parsed.RATE_LIMIT_STATUS_MAX,
    ...(parsed.ENTRA_AUTHORITY ? { entraAuthority: parsed.ENTRA_AUTHORITY } : {}),
    ...(parsed.ENTRA_CLIENT_ID ? { entraClientId: parsed.ENTRA_CLIENT_ID } : {}),
    ...(entraAudience ? { entraAudience } : {}),
    ...(resolvedAuthMode === "local"
      ? { localAuthSecret: parsed.LOCAL_AUTH_SECRET || DEFAULT_LOCAL_AUTH_SECRET }
      : {}),
  };
}
