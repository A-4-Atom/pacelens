import { describe, expect, it } from "vitest";
import { CURRENT_SESSION_SCHEMA, PACELENS_SCHEMA_VERSION } from "../src/index.js";

describe("@pacelens/core smoke", () => {
  it("exports schema version 1", () => {
    expect(PACELENS_SCHEMA_VERSION).toBe(1);
    expect(CURRENT_SESSION_SCHEMA).toBe(1);
  });
});
