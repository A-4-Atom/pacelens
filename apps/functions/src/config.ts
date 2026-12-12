import { z } from "zod";

const DEFAULT_AZURITE_CONNECTION_STRING =
  "DefaultEndpointsProtocol=http;AccountName=devstoreaccount1;AccountKey=Eby8vdM02xNOcqFlqUwJPLlmEtlCDXJ1OUzFT50uSRZ6IFsuFq2UVErCz4I6tq/K1SZFPTOtr/KBHBeksoGMGw==;BlobEndpoint=http://127.0.0.1:10000/devstoreaccount1;";

export const DEFAULT_MAX_COMPRESSED_LD_BYTES = 80 * 1024 * 1024;
export const DEFAULT_MAX_DECOMPRESSED_LD_BYTES = 80 * 1024 * 1024;
export const DEFAULT_MAX_COMPRESSED_LDX_BYTES = 64 * 1024;
export const DEFAULT_MAX_DECOMPRESSED_LDX_BYTES = 64 * 1024;

const EnvSchema = z.object({
  PACELENS_STORAGE: z.enum(["local", "azure"]).default("local"),
  AZURE_STORAGE_ACCOUNT_NAME: z.string().optional(),
  AZURE_STORAGE_CONNECTION_STRING: z.string().optional(),
  AZURE_STORAGE_RAW_CONTAINER: z.string().min(1).default("raw"),
  AZURE_STORAGE_PROCESSED_CONTAINER: z.string().min(1).default("processed"),
  AZURE_STORAGE_LOCAL_SESSIONS_CONTAINER: z.string().min(1).default("local-sessions"),
  COSMOS_ENDPOINT: z.string().optional(),
  COSMOS_DATABASE: z.string().min(1).default("pacelens"),
  COSMOS_CONTAINER: z.string().min(1).default("sessions"),
  MAX_LD_BYTES: z.coerce.number().int().positive().default(DEFAULT_MAX_DECOMPRESSED_LD_BYTES),
  MAX_LDX_BYTES: z.coerce.number().int().positive().default(DEFAULT_MAX_DECOMPRESSED_LDX_BYTES),
});

export interface FunctionsConfig {
  storageMode: "local" | "azure";
  storageAccountName?: string;
  storageConnectionString?: string;
  rawContainer: string;
  processedContainer: string;
  localSessionsContainer: string;
  cosmosEndpoint?: string;
  cosmosDatabase: string;
  cosmosContainer: string;
  maxLdBytes: number;
  maxLdxBytes: number;
}

export function loadFunctionsConfig(env: NodeJS.ProcessEnv = process.env): FunctionsConfig {
  const parsed = EnvSchema.parse(env);

  if (parsed.PACELENS_STORAGE === "azure") {
    if (!parsed.AZURE_STORAGE_ACCOUNT_NAME) {
      throw new Error("AZURE_STORAGE_ACCOUNT_NAME is required when PACELENS_STORAGE=azure");
    }
    if (!parsed.COSMOS_ENDPOINT) {
      throw new Error("COSMOS_ENDPOINT is required when PACELENS_STORAGE=azure");
    }
  }

  return {
    storageMode: parsed.PACELENS_STORAGE,
    ...(parsed.AZURE_STORAGE_ACCOUNT_NAME
      ? { storageAccountName: parsed.AZURE_STORAGE_ACCOUNT_NAME }
      : {}),
    ...(parsed.PACELENS_STORAGE === "local"
      ? {
          storageConnectionString:
            parsed.AZURE_STORAGE_CONNECTION_STRING || DEFAULT_AZURITE_CONNECTION_STRING,
        }
      : {}),
    rawContainer: parsed.AZURE_STORAGE_RAW_CONTAINER,
    processedContainer: parsed.AZURE_STORAGE_PROCESSED_CONTAINER,
    localSessionsContainer: parsed.AZURE_STORAGE_LOCAL_SESSIONS_CONTAINER,
    ...(parsed.COSMOS_ENDPOINT ? { cosmosEndpoint: parsed.COSMOS_ENDPOINT } : {}),
    cosmosDatabase: parsed.COSMOS_DATABASE,
    cosmosContainer: parsed.COSMOS_CONTAINER,
    maxLdBytes: parsed.MAX_LD_BYTES,
    maxLdxBytes: parsed.MAX_LDX_BYTES,
  };
}
