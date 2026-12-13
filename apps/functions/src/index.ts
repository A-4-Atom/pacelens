import type { EventGridEvent, HttpRequest, InvocationContext, Timer } from "@azure/functions";
import type { ProcessorLogger } from "./deps.js";
import { initFunctionsTelemetry } from "./telemetry.js";

// Initialize OpenTelemetry before loading Azure Functions / SDK instrumentation targets.
initFunctionsTelemetry("pacelens-functions");

const [
  { app },
  { z },
  { createAzureProcessorDeps },
  { loadFunctionsConfig },
  { cleanupStuckUploads, extractSessionIdFromBlobSubject, processSession },
] = await Promise.all([
  import("@azure/functions"),
  import("zod"),
  import("./azureDeps.js"),
  import("./config.js"),
  import("./processSession.js"),
]);

const UuidSchema = z.uuid();

function toLogger(context: InvocationContext): ProcessorLogger {
  return {
    info: (message, meta) => context.log(message, meta ?? {}),
    warn: (message, meta) => context.warn(message, meta ?? {}),
    error: (message, meta) => context.error(message, meta ?? {}),
  };
}

const config = loadFunctionsConfig();

app.eventGrid("processTelemetryBlob", {
  handler: async (event: EventGridEvent, context: InvocationContext) => {
    const sessionId = extractSessionIdFromBlobSubject(event.subject);
    if (!sessionId) {
      context.warn("Ignoring Event Grid event with unexpected subject", { subject: event.subject });
      return;
    }
    const deps = createAzureProcessorDeps(config, toLogger(context));
    await processSession(sessionId, deps);
  },
});

if (config.storageMode === "local") {
  app.http("localProcessSession", {
    route: "local/process/{id}",
    methods: ["POST"],
    authLevel: "anonymous",
    handler: async (request: HttpRequest, context: InvocationContext) => {
      const idParam = UuidSchema.safeParse(request.params.id);
      if (!idParam.success) {
        return {
          status: 400,
          jsonBody: { error: "Invalid session ID" },
        };
      }
      const deps = createAzureProcessorDeps(config, toLogger(context));
      const result = await processSession(idParam.data, deps);
      return {
        status: result.status === "skipped" ? 404 : 200,
        jsonBody: result,
      };
    },
  });
}

app.timer("cleanupStuckUploads", {
  schedule: "0 0 * * * *",
  handler: async (_timer: Timer, context: InvocationContext) => {
    const deps = createAzureProcessorDeps(config, toLogger(context));
    await cleanupStuckUploads(deps);
  },
});

export * from "./config.js";
export * from "./deps.js";
export * from "./gunzipLimit.js";
export * from "./memoryDeps.js";
export * from "./processSession.js";
export * from "./telemetry.js";
