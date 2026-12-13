import { shutdownAzureMonitor, useAzureMonitor } from "@azure/monitor-opentelemetry";
import { SpanStatusCode, trace } from "@opentelemetry/api";

let initialized = false;

export function initFunctionsTelemetry(serviceName = "pacelens-functions"): void {
  if (initialized) return;
  const connectionString = process.env.APPLICATIONINSIGHTS_CONNECTION_STRING?.trim();
  if (!connectionString) return;

  process.env.OTEL_SERVICE_NAME ??= serviceName;
  useAzureMonitor({
    azureMonitorExporterOptions: { connectionString },
    instrumentationOptions: {
      http: { enabled: true },
      azureSdk: { enabled: true },
    },
  });
  initialized = true;
}

export async function shutdownFunctionsTelemetry(): Promise<void> {
  if (!initialized) return;
  await shutdownAzureMonitor();
}

export async function withSessionSpan<T>(
  spanName: string,
  sessionId: string,
  fn: () => Promise<T>,
): Promise<T> {
  const tracer = trace.getTracer("pacelens");
  return tracer.startActiveSpan(spanName, async (span) => {
    span.setAttribute("pacelens.session_id", sessionId);
    try {
      const res = await fn();
      span.setStatus({ code: SpanStatusCode.OK });
      return res;
    } catch (err) {
      span.recordException(err instanceof Error ? err : new Error(String(err)));
      span.setStatus({
        code: SpanStatusCode.ERROR,
        message: err instanceof Error ? err.message : String(err),
      });
      throw err;
    } finally {
      span.end();
    }
  });
}
