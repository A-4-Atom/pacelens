import { describe, expect, it } from "vitest";
import {
  AuthUserSchema,
  CURRENT_SESSION_SCHEMA,
  ClaimSessionRequestSchema,
  ClaimSessionResponseSchema,
  CreateSessionRequestSchema,
  CreateSessionResponseSchema,
  DEFAULT_SESSION_TTL_SECONDS,
  DeleteSessionRequestSchema,
  DevLoginRequestSchema,
  DevLoginResponseSchema,
  MeResponseSchema,
  MySessionsResponseSchema,
  PublicSessionSummarySchema,
  SessionDataUrlResponseSchema,
  SessionStatusResponseSchema,
  SessionSummarySchema,
  toPublicSessionSummary,
} from "../src/index.js";

const SAMPLE_UUID = "b7c12a34-5678-4abc-9def-0123456789ab";

describe("v0.2 API and Cosmos schemas", () => {
  it("validates CreateSessionRequest and CreateSessionResponse", () => {
    expect(CreateSessionRequestSchema.parse({ hasLdx: true })).toEqual({ hasLdx: true });
    expect(() => CreateSessionRequestSchema.parse({})).toThrow();

    const withLdx = CreateSessionResponseSchema.parse({
      sessionId: SAMPLE_UUID,
      uploadUrls: {
        ld: "https://storage.example/raw/session/telemetry.ld.gz?sig=1",
        ldx: "https://storage.example/raw/session/telemetry.ldx.gz?sig=2",
      },
      deleteToken: "secret-delete-token",
    });
    expect(withLdx.uploadUrls.ldx).toBeDefined();

    const withoutLdx = CreateSessionResponseSchema.parse({
      sessionId: SAMPLE_UUID,
      uploadUrls: {
        ld: "http://127.0.0.1:10000/devstoreaccount1/raw/session/telemetry.ld.gz",
      },
      deleteToken: "secret-delete-token",
    });
    expect(withoutLdx.uploadUrls.ldx).toBeUndefined();

    expect(() =>
      CreateSessionResponseSchema.parse({
        sessionId: "not-a-uuid",
        uploadUrls: { ld: "https://storage.example/ld" },
        deleteToken: "tok",
      }),
    ).toThrow();
  });

  it("validates SessionStatusResponse across lifecycle states", () => {
    expect(SessionStatusResponseSchema.parse({ status: "uploading" })).toEqual({
      status: "uploading",
    });
    expect(SessionStatusResponseSchema.parse({ status: "processing" })).toEqual({
      status: "processing",
    });
    expect(SessionStatusResponseSchema.parse({ status: "ready" })).toEqual({
      status: "ready",
    });
    expect(
      SessionStatusResponseSchema.parse({
        status: "failed",
        error: "Invalid .ld header",
      }),
    ).toEqual({
      status: "failed",
      error: "Invalid .ld header",
    });
    expect(() => SessionStatusResponseSchema.parse({ status: "unknown" })).toThrow();
  });

  it("validates SessionSummary and strips private fields in toPublicSessionSummary", () => {
    const uploadingDoc = SessionSummarySchema.parse({
      id: SAMPLE_UUID,
      schemaVersion: CURRENT_SESSION_SCHEMA,
      status: "uploading",
      createdAt: "2026-12-12T10:00:00Z",
      ttl: DEFAULT_SESSION_TTL_SECONDS,
      ownerId: null,
      deleteTokenHash: "a".repeat(64),
      meta: null,
      stats: null,
      laps: null,
      insights: null,
      dataBlob: null,
    });
    expect(uploadingDoc.status).toBe("uploading");

    const readyDoc = SessionSummarySchema.parse({
      id: SAMPLE_UUID,
      schemaVersion: CURRENT_SESSION_SCHEMA,
      status: "ready",
      createdAt: "2026-12-12T10:00:00Z",
      ttl: DEFAULT_SESSION_TTL_SECONDS,
      ownerId: null,
      deleteTokenHash: "b".repeat(64),
      meta: {
        venue: "monza",
        vehicle: "NSX GT3 EVO",
        driver: "Test Driver",
        date: "08/12/2026",
        time: "14:07:16",
        hasLdx: true,
        gridStepM: 5,
        gridCount: 1159,
      },
      stats: {
        bestLapNumber: 2,
        bestLapTimeMs: 123_157,
        topSpeedKmh: 269,
        avgSpeedKmh: 169,
        spreadMs: 885,
        timedLapCount: 2,
        totalLapsRecorded: 3,
      },
      laps: [
        {
          lapNumber: 2,
          timeMs: 123_157,
          startTimeS: 6.4,
          endTimeS: 129.557,
          rawDistanceM: 5790,
          approx: false,
        },
      ],
      insights: [
        {
          id: "abs-activity",
          title: "ABS activity",
          detail: "ABS is active for 4–5% of each timed lap.",
          severity: "info",
        },
      ],
      dataBlob: `processed/${SAMPLE_UUID}/session.bin`,
    });

    const publicSummary = toPublicSessionSummary(readyDoc);
    expect(PublicSessionSummarySchema.parse(publicSummary)).toEqual(publicSummary);
    expect(publicSummary.hasOwner).toBe(false);
    expect(publicSummary.isOwner).toBe(false);
    expect("deleteTokenHash" in publicSummary).toBe(false);
    expect("ownerId" in publicSummary).toBe(false);
    expect("ttl" in publicSummary).toBe(false);
    expect("dataBlob" in publicSummary).toBe(false);

    const ownedSummary = toPublicSessionSummary({ ...readyDoc, ownerId: "user-1" }, "user-1");
    expect(ownedSummary.hasOwner).toBe(true);
    expect(ownedSummary.isOwner).toBe(true);
  });

  it("validates v0.3 auth, profile, claim, and my-sessions schemas", () => {
    const user = AuthUserSchema.parse({
      id: "user-123",
      email: "driver@example.com",
      name: "Alex Driver",
      provider: "entra",
    });
    expect(MeResponseSchema.parse({ user }).user.id).toBe("user-123");
    expect(ClaimSessionRequestSchema.parse({ deleteToken: "tok-1" })).toEqual({
      deleteToken: "tok-1",
    });
    expect(DevLoginRequestSchema.parse({ email: "driver@example.com", name: "Alex" })).toEqual({
      email: "driver@example.com",
      name: "Alex",
    });
    expect(DevLoginResponseSchema.parse({ token: "jwt-token", user }).token).toBe("jwt-token");
    expect(MySessionsResponseSchema.parse({ sessions: [] }).sessions).toEqual([]);
    expect(
      ClaimSessionResponseSchema.parse({
        session: {
          id: SAMPLE_UUID,
          schemaVersion: CURRENT_SESSION_SCHEMA,
          status: "uploading",
          createdAt: "2026-12-12T10:00:00Z",
          meta: null,
          stats: null,
          laps: null,
          insights: null,
          hasOwner: true,
          isOwner: true,
        },
      }).session.isOwner,
    ).toBe(true);
  });

  it("validates SessionDataUrlResponse and DeleteSessionRequest", () => {
    expect(
      SessionDataUrlResponseSchema.parse({
        url: "https://storage.example/processed/id/session.bin?sig=abc",
        expiresAt: "2026-12-12T10:15:00Z",
      }),
    ).toBeDefined();

    expect(DeleteSessionRequestSchema.parse({ deleteToken: "tok" })).toEqual({
      deleteToken: "tok",
    });
    expect(() => DeleteSessionRequestSchema.parse({ deleteToken: "" })).toThrow();
  });
});
