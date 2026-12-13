import { initTelemetry, shutdownTelemetry } from "./telemetry.js";

// Initialize OpenTelemetry before importing HTTP / Azure SDK modules so auto-instrumentation hooks attach.
initTelemetry("pacelens-api");

async function main() {
  const [
    { buildApp },
    { EntraJwtVerifier, LocalJwtVerifier, NoopAuthVerifier },
    { loadApiConfig },
    { AzuriteBlobSessionStore, AzureBlobStore, CosmosSessionStore, HttpProcessorNotifier },
    { NoopProcessorNotifier },
  ] = await Promise.all([
    import("./app.js"),
    import("./auth/verifier.js"),
    import("./config.js"),
    import("./store/azure.js"),
    import("./store/memory.js"),
  ]);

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

  const authVerifier =
    config.authMode === "local"
      ? new LocalJwtVerifier(config.localAuthSecret!)
      : config.authMode === "entra"
        ? new EntraJwtVerifier({
            authority: config.entraAuthority!,
            audience: config.entraAudience!,
          })
        : new NoopAuthVerifier();

  const app = await buildApp({
    config,
    sessions,
    blobs,
    processorNotifier,
    authVerifier,
  });

  const shutdown = async () => {
    await app.close();
    await shutdownTelemetry();
    process.exit(0);
  };
  process.on("SIGINT", () => void shutdown());
  process.on("SIGTERM", () => void shutdown());

  await app.listen({ port: config.port, host: config.host });
}

void main();
