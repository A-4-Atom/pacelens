import { buildApp } from "./app.js";
import { loadApiConfig } from "./config.js";
import {
  AzuriteBlobSessionStore,
  AzureBlobStore,
  CosmosSessionStore,
  HttpProcessorNotifier,
} from "./store/azure.js";
import { NoopProcessorNotifier } from "./store/memory.js";

async function main() {
  const config = loadApiConfig();

  const sessions =
    config.storageMode === "azure"
      ? new CosmosSessionStore(config)
      : new AzuriteBlobSessionStore(config.storageConnectionString!, config.localSessionsContainer);

  const blobs = new AzureBlobStore(config);
  const processorNotifier =
    config.storageMode === "local"
      ? new HttpProcessorNotifier(config.localProcessorUrl)
      : new NoopProcessorNotifier();

  const app = await buildApp({
    config,
    sessions,
    blobs,
    processorNotifier,
  });

  const shutdown = async () => {
    await app.close();
    process.exit(0);
  };
  process.on("SIGINT", () => void shutdown());
  process.on("SIGTERM", () => void shutdown());

  await app.listen({ port: config.port, host: config.host });
}

void main();
