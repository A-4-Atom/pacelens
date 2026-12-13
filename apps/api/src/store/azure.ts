import { CosmosClient } from "@azure/cosmos";
import { DefaultAzureCredential } from "@azure/identity";
import {
  BlobSASPermissions,
  BlobServiceClient,
  type ContainerClient,
  SASProtocol,
  StorageSharedKeyCredential,
  generateBlobSASQueryParameters,
} from "@azure/storage-blob";
import { SessionSummarySchema, type SessionSummary } from "@pacelens/core";
import type { ApiConfig } from "../config.js";
import type {
  BlobStore,
  ProcessorNotifier,
  ReadUrlResult,
  SessionStore,
  UploadUrls,
} from "./types.js";

const UPLOAD_SAS_TTL_MS = 15 * 60 * 1000;
const READ_SAS_TTL_MS = 15 * 60 * 1000;

function parseSharedKeyFromConnectionString(connStr: string): StorageSharedKeyCredential {
  const parts = new Map<string, string>();
  for (const segment of connStr.split(";")) {
    const idx = segment.indexOf("=");
    if (idx <= 0) continue;
    parts.set(segment.slice(0, idx), segment.slice(idx + 1));
  }
  const accountName = parts.get("AccountName");
  const accountKey = parts.get("AccountKey");
  if (!accountName || !accountKey) {
    throw new Error("Connection string must contain AccountName and AccountKey for local SAS");
  }
  return new StorageSharedKeyCredential(accountName, accountKey);
}

function rewriteOrigin(rawUrl: string, publicEndpoint?: string): string {
  if (!publicEndpoint) return rawUrl;
  const parsed = new URL(rawUrl);
  const target = new URL(publicEndpoint);
  parsed.protocol = target.protocol;
  parsed.hostname = target.hostname;
  parsed.port = target.port;
  return parsed.toString();
}

function isNotFoundError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const record = err as { statusCode?: unknown; code?: unknown };
  return (
    record.statusCode === 404 ||
    record.code === "NotFound" ||
    record.code === "BlobNotFound" ||
    record.code === "ContainerNotFound"
  );
}

export class CosmosSessionStore implements SessionStore {
  private readonly container;

  constructor(config: ApiConfig) {
    if (!config.cosmosEndpoint) {
      throw new Error("COSMOS_ENDPOINT is required");
    }
    const client = new CosmosClient({
      endpoint: config.cosmosEndpoint,
      aadCredentials: new DefaultAzureCredential(),
    });
    this.container = client.database(config.cosmosDatabase).container(config.cosmosContainer);
  }

  async create(doc: SessionSummary): Promise<void> {
    await this.container.items.create(doc);
  }

  async get(id: string): Promise<SessionSummary | null> {
    try {
      const { resource } = await this.container.item(id, id).read<Record<string, unknown>>();
      if (!resource) return null;
      return SessionSummarySchema.parse(resource);
    } catch (err) {
      if (isNotFoundError(err)) return null;
      throw err;
    }
  }

  async replace(doc: SessionSummary): Promise<boolean> {
    try {
      await this.container.item(doc.id, doc.id).replace(doc);
      return true;
    } catch (err) {
      if (isNotFoundError(err)) return false;
      throw err;
    }
  }

  async listByOwner(ownerId: string): Promise<SessionSummary[]> {
    const { resources } = await this.container.items
      .query<Record<string, unknown>>({
        query: "SELECT * FROM c WHERE c.ownerId = @ownerId ORDER BY c.createdAt DESC",
        parameters: [{ name: "@ownerId", value: ownerId }],
      })
      .fetchAll();
    return resources.map((r) => SessionSummarySchema.parse(r));
  }

  async delete(id: string): Promise<boolean> {
    try {
      await this.container.item(id, id).delete();
      return true;
    } catch (err) {
      if (isNotFoundError(err)) return false;
      throw err;
    }
  }
}

/**
 * Local Azurite-backed session metadata store used when `PACELENS_STORAGE=local`
 * so `apps/api` and `apps/functions` share session documents without Cosmos DB.
 */
export class AzuriteBlobSessionStore implements SessionStore {
  private readonly containerClient: ContainerClient;
  private containerReady = false;

  constructor(connectionString: string, containerName: string) {
    const serviceClient = BlobServiceClient.fromConnectionString(connectionString);
    this.containerClient = serviceClient.getContainerClient(containerName);
  }

  private async ensureContainer(): Promise<void> {
    if (this.containerReady) return;
    await this.containerClient.createIfNotExists();
    this.containerReady = true;
  }

  async create(doc: SessionSummary): Promise<void> {
    await this.ensureContainer();
    const blob = this.containerClient.getBlockBlobClient(`${doc.id}.json`);
    const body = JSON.stringify(doc);
    await blob.upload(body, Buffer.byteLength(body), {
      blobHTTPHeaders: { blobContentType: "application/json" },
    });
  }

  async get(id: string): Promise<SessionSummary | null> {
    await this.ensureContainer();
    const blob = this.containerClient.getBlockBlobClient(`${id}.json`);
    try {
      const downloaded = await blob.downloadToBuffer();
      const raw: unknown = JSON.parse(downloaded.toString("utf8"));
      return SessionSummarySchema.parse(raw);
    } catch (err) {
      if (isNotFoundError(err)) return null;
      throw err;
    }
  }

  async replace(doc: SessionSummary): Promise<boolean> {
    await this.ensureContainer();
    const blob = this.containerClient.getBlockBlobClient(`${doc.id}.json`);
    if (!(await blob.exists())) return false;
    const body = JSON.stringify(doc);
    try {
      await blob.upload(body, Buffer.byteLength(body), {
        blobHTTPHeaders: { blobContentType: "application/json" },
        conditions: { ifMatch: "*" },
      });
      return true;
    } catch (err) {
      const statusCode = (err as { statusCode?: unknown } | null)?.statusCode;
      if (isNotFoundError(err) || statusCode === 412) return false;
      throw err;
    }
  }

  async listByOwner(ownerId: string): Promise<SessionSummary[]> {
    await this.ensureContainer();
    const results: SessionSummary[] = [];
    for await (const item of this.containerClient.listBlobsFlat()) {
      if (!item.name.endsWith(".json")) continue;
      try {
        const downloaded = await this.containerClient
          .getBlockBlobClient(item.name)
          .downloadToBuffer();
        const parsed = SessionSummarySchema.safeParse(JSON.parse(downloaded.toString("utf8")));
        if (parsed.success && parsed.data.ownerId === ownerId) {
          results.push(parsed.data);
        }
      } catch (err) {
        if (!isNotFoundError(err)) throw err;
      }
    }
    results.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return results;
  }

  async delete(id: string): Promise<boolean> {
    await this.ensureContainer();
    const blob = this.containerClient.getBlockBlobClient(`${id}.json`);
    const res = await blob.deleteIfExists();
    return res.succeeded;
  }
}

export class AzureBlobStore implements BlobStore {
  private readonly serviceClient: BlobServiceClient;
  private readonly sharedKeyCredential: StorageSharedKeyCredential | null;
  private readonly rawContainer: string;
  private readonly processedContainer: string;
  private readonly publicBlobEndpoint?: string;
  private readonly storageMode: "local" | "azure";
  private containersInitialized = false;

  constructor(config: ApiConfig) {
    this.storageMode = config.storageMode;
    this.rawContainer = config.rawContainer;
    this.processedContainer = config.processedContainer;
    if (config.publicBlobEndpoint) {
      this.publicBlobEndpoint = config.publicBlobEndpoint;
    }

    if (config.storageMode === "local") {
      if (!config.storageConnectionString) {
        throw new Error("AZURE_STORAGE_CONNECTION_STRING is required in local mode");
      }
      this.serviceClient = BlobServiceClient.fromConnectionString(config.storageConnectionString);
      this.sharedKeyCredential = parseSharedKeyFromConnectionString(config.storageConnectionString);
    } else {
      if (!config.storageAccountName) {
        throw new Error("AZURE_STORAGE_ACCOUNT_NAME is required in azure mode");
      }
      const accountUrl = `https://${config.storageAccountName}.blob.core.windows.net`;
      this.serviceClient = new BlobServiceClient(accountUrl, new DefaultAzureCredential());
      this.sharedKeyCredential = null;
    }
  }

  private async ensureLocalContainers(): Promise<void> {
    if (this.storageMode !== "local" || this.containersInitialized) return;
    await Promise.all([
      this.serviceClient.getContainerClient(this.rawContainer).createIfNotExists(),
      this.serviceClient.getContainerClient(this.processedContainer).createIfNotExists(),
    ]);
    this.containersInitialized = true;
  }

  private async mintBlobSasUrl(
    containerName: string,
    blobName: string,
    permissions: string,
    ttlMs: number,
  ): Promise<{ url: string; expiresAt: string }> {
    const startsOn = new Date(Date.now() - 60_000);
    const expiresOn = new Date(Date.now() + ttlMs);
    const blobClient = this.serviceClient.getContainerClient(containerName).getBlobClient(blobName);

    let sasParams: string;
    if (this.sharedKeyCredential) {
      sasParams = generateBlobSASQueryParameters(
        {
          containerName,
          blobName,
          permissions: BlobSASPermissions.parse(permissions),
          startsOn,
          expiresOn,
          protocol: SASProtocol.HttpsAndHttp,
        },
        this.sharedKeyCredential,
      ).toString();
    } else {
      const delegationKey = await this.serviceClient.getUserDelegationKey(startsOn, expiresOn);
      const accountName = this.serviceClient.accountName;
      sasParams = generateBlobSASQueryParameters(
        {
          containerName,
          blobName,
          permissions: BlobSASPermissions.parse(permissions),
          startsOn,
          expiresOn,
          protocol: SASProtocol.Https,
        },
        delegationKey,
        accountName,
      ).toString();
    }

    const fullUrl = rewriteOrigin(`${blobClient.url}?${sasParams}`, this.publicBlobEndpoint);
    return { url: fullUrl, expiresAt: expiresOn.toISOString() };
  }

  async createUploadUrls(sessionId: string, hasLdx: boolean): Promise<UploadUrls> {
    await this.ensureLocalContainers();
    const ldRes = await this.mintBlobSasUrl(
      this.rawContainer,
      `${sessionId}/telemetry.ld.gz`,
      "cw",
      UPLOAD_SAS_TTL_MS,
    );

    if (!hasLdx) {
      return { ld: ldRes.url };
    }

    const ldxRes = await this.mintBlobSasUrl(
      this.rawContainer,
      `${sessionId}/telemetry.ldx.gz`,
      "cw",
      UPLOAD_SAS_TTL_MS,
    );
    return { ld: ldRes.url, ldx: ldxRes.url };
  }

  async createReadUrl(blobPath: string): Promise<ReadUrlResult> {
    await this.ensureLocalContainers();
    const prefix = `${this.processedContainer}/`;
    const blobName = blobPath.startsWith(prefix) ? blobPath.slice(prefix.length) : blobPath;
    return this.mintBlobSasUrl(this.processedContainer, blobName, "r", READ_SAS_TTL_MS);
  }

  async deleteSessionBlobs(sessionId: string): Promise<void> {
    await Promise.all([
      this.deletePrefix(this.rawContainer, `${sessionId}/`),
      this.deletePrefix(this.processedContainer, `${sessionId}/`),
    ]);
  }

  private async deletePrefix(containerName: string, prefix: string): Promise<void> {
    const container = this.serviceClient.getContainerClient(containerName);
    try {
      for await (const blob of container.listBlobsFlat({ prefix })) {
        await container.deleteBlob(blob.name, { deleteSnapshots: "include" });
      }
    } catch (err) {
      if (!isNotFoundError(err)) throw err;
    }
  }
}

export class HttpProcessorNotifier implements ProcessorNotifier {
  constructor(private readonly processorBaseUrl: string) {}

  async notifyUploaded(sessionId: string): Promise<void> {
    const url = `${this.processorBaseUrl.replace(/\/+$/, "")}/api/local/process/${encodeURIComponent(sessionId)}`;
    const res = await fetch(url, { method: "POST" });
    if (!res.ok) {
      const body = await res.text().catch(() => "");
      throw new Error(`Local processor returned ${res.status}: ${body.slice(0, 200)}`);
    }
  }
}
