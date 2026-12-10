import { analyzeSession, type Session } from "@pacelens/core";

export interface WorkerRequest {
  id: number;
  ldBuffer: ArrayBuffer;
  ldxBuffer: ArrayBuffer | null;
}

export type WorkerResponse =
  { id: number; ok: true; session: Session } | { id: number; ok: false; error: string };

function collectTransferables(session: Session): Transferable[] {
  const buffers = new Set<ArrayBuffer>();
  buffers.add(session.track.x.buffer as ArrayBuffer);
  buffers.add(session.track.y.buffer as ArrayBuffer);

  for (const lap of session.lapTraces) {
    buffers.add(lap.timeS.buffer as ArrayBuffer);
    buffers.add(lap.speedKmh.buffer as ArrayBuffer);
    buffers.add(lap.throttlePct.buffer as ArrayBuffer);
    buffers.add(lap.brakePct.buffer as ArrayBuffer);
    buffers.add(lap.steerDeg.buffer as ArrayBuffer);
    buffers.add(lap.gear.buffer as ArrayBuffer);
    buffers.add(lap.latG.buffer as ArrayBuffer);
    buffers.add(lap.lonG.buffer as ArrayBuffer);
  }
  return Array.from(buffers);
}

self.onmessage = (event: MessageEvent<WorkerRequest>) => {
  const { id, ldBuffer, ldxBuffer } = event.data;
  try {
    const session = analyzeSession(ldBuffer, ldxBuffer);
    const transfer = collectTransferables(session);
    const response: WorkerResponse = { id, ok: true, session };
    self.postMessage(response, { transfer });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to parse telemetry files";
    const response: WorkerResponse = { id, ok: false, error: message };
    self.postMessage(response);
  }
};
