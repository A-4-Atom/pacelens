import { Readable } from "node:stream";
import { CosmosClient } from "@azure/cosmos";
import { DefaultAzureCredential } from "@azure/identity";
import { BlobServiceClient, type ContainerClient } from "@azure/storage-blob";
import { SessionSummarySchema, type SessionSummary } from "@pacelens/core";
import type { FunctionsConfig } from "./config.js";
import type { ProcessorDeps, ProcessorLogger, RawBlobDownload } from "./deps.js";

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

function toNodeReadable(body: NodeJS.ReadableStream | undefined): Readable {
  if (!body) {
    throw new Error("Blob download response returned no stream");
  }
  if (body instanceof Readable) {
    return body;
  }
  return Readable.from(body);
}

export function createAzureProcessorDeps(
  config: FunctionsConfig,
  log?: ProcessorLogger,
): ProcessorDeps {
  const blobServiceClient =
    config.storageMode === "local"
      ? BlobServiceClient.fromConnectionString(config.storageConnectionString!)
      : new BlobServiceClient(
          `https://${config.storageAccountName!}.blob.core.windows.net`,
          new DefaultAzureCredential(),
        );

  const rawContainer: ContainerClient = blobServiceClient.getContainerClient(config.rawContainer);
  const processedContainer: ContainerClient = blobServiceClient.getContainerClient(
    config.processedContainer,
  );

  const cosmosContainer =
    config.storageMode === "azure"
      ? new CosmosClient({
          endpoint: config.cosmosEndpoint!,
          aadCredentials: new DefaultAzureCredential(),
        })
          .database(config.cosmosDatabase)
          .container(config.cosmosContainer)
      : null;

  const localSessionsContainer =
    config.storageMode === "local"
      ? blobServiceClient.getContainerClient(config.localSessionsContainer)
      : null;

  async function getSession(id: string): Promise<SessionSummary | null> {
    if (cosmosContainer) {
      try {
        const { resource } = await cosmosContainer.item(id, id).read<Record<string, unknown>>();
        if (!resource) return null;
        return SessionSummarySchema.parse(resource);
      } catch (err) {
        if (isNotFoundError(err)) return null;
        throw err;
      }
    }

    if (!localSessionsContainer) return null;
    try {
      await localSessionsContainer.createIfNotExists();
      const downloaded = await localSessionsContainer
        .getBlockBlobClient(`${id}.json`)
        .downloadToBuffer();
      const raw: unknown = JSON.parse(downloaded.toString("utf8"));
      return SessionSummarySchema.parse(raw);
    } catch (err) {
      if (isNotFoundError(err)) return null;
      throw err;
    }
  }

  async function replaceSessionIfExists(doc: SessionSummary): Promise<boolean> {
    if (cosmosContainer) {
      try {
        await cosmosContainer.item(doc.id, doc.id).replace(doc);
        return true;
      } catch (err) {
        if (isNotFoundError(err)) return false;
        throw err;
      }
    }

    if (!localSessionsContainer) return false;
    await localSessionsContainer.createIfNotExists();
    const blob = localSessionsContainer.getBlockBlobClient(`${doc.id}.json`);
    if (!(await blob.exists())) {
      return false;
    }
    const body = JSON.stringify(doc);
    try {
      await blob.upload(body, Buffer.byteLength(body), {
        blobHTTPHeaders: { blobContentType: "application/json" },
        conditions: { ifMatch: "*" },
      });
      return true;
    } catch (err) {
      const code = (err as { statusCode?: unknown; code?: unknown } | null)?.statusCode;
      if (isNotFoundError(err) || code === 412) return false;
      throw err;
    }
  }

  async function listStuckUploadingSessions(cutoffIso: string): Promise<SessionSummary[]> {
    if (cosmosContainer) {
      const query = {
        query: "SELECT * FROM c WHERE c.status = @status AND c.createdAt < @cutoff",
        parameters: [
          { name: "@status", value: "uploading" },
          { name: "@cutoff", value: cutoffIso },
        ],
      };
      const { resources } = await cosmosContainer.items
        .query<Record<string, unknown>>(query)
        .fetchAll();
      return resources.map((r) => SessionSummarySchema.parse(r));
    }

    if (!localSessionsContainer) return [];
    const results: SessionSummary[] = [];
    try {
      await localSessionsContainer.createIfNotExists();
      for await (const blob of localSessionsContainer.listBlobsFlat()) {
        if (!blob.name.endsWith(".json")) continue;
        const buf = await localSessionsContainer.getBlockBlobClient(blob.name).downloadToBuffer();
        const doc = SessionSummarySchema.parse(JSON.parse(buf.toString("utf8")));
        if (doc.status === "uploading" && doc.createdAt < cutoffIso) {
          results.push(doc);
        }
      }
    } catch (err) {
      if (!isNotFoundError(err)) throw err;
    }
    return results;
  }

  async function getRawBlob(
    sessionId: string,
    filename: "telemetry.ld.gz" | "telemetry.ldx.gz",
  ): Promise<RawBlobDownload | null> {
    const blobClient = rawContainer.getBlobClient(`${sessionId}/${filename}`);
    try {
      const props = await blobClient.getProperties();
      const contentLength = props.contentLength ?? 0;
      return {
        contentLength,
        stream: async () => {
          const res = await blobClient.download(0);
          return toNodeReadable(res.readableStreamBody);
        },
      };
    } catch (err) {
      if (isNotFoundError(err)) return null;
      throw err;
    }
  }

  async function uploadProcessedBlob(sessionId: string, gzippedBytes: Uint8Array): Promise<void> {
    if (config.storageMode === "local") {
      await processedContainer.createIfNotExists();
    }
    const blobClient = processedContainer.getBlockBlobClient(`${sessionId}/session.bin`);
    await blobClient.uploadData(gzippedBytes, {
      blobHTTPHeaders: {
        blobContentType: "application/octet-stream",
        blobContentEncoding: "gzip",
      },
    });
  }

  async function deleteProcessedBlob(sessionId: string): Promise<void> {
    try {
      for await (const blob of processedContainer.listBlobsFlat({ prefix: `${sessionId}/` })) {
        await processedContainer.deleteBlob(blob.name, { deleteSnapshots: "include" });
      }
    } catch (err) {
      if (!isNotFoundError(err)) throw err;
    }
  }

  async function deleteRawBlobs(sessionId: string): Promise<void> {
    try {
      for await (const blob of rawContainer.listBlobsFlat({ prefix: `${sessionId}/` })) {
        await rawContainer.deleteBlob(blob.name, { deleteSnapshots: "include" });
      }
    } catch (err) {
      if (!isNotFoundError(err)) throw err;
    }
  }

  return {
    getSession,
    replaceSessionIfExists,
    listStuckUploadingSessions,
    getRawBlob,
    uploadProcessedBlob,
    deleteProcessedBlob,
    deleteRawBlobs,
    maxLdBytes: config.maxLdBytes,
    maxLdxBytes: config.maxLdxBytes,
    ...(log ? { log } : {}),
  };
}
