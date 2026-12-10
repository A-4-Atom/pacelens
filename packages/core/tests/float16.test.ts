import { describe, expect, it } from "vitest";
import { decodeFloat16 } from "../src/index.js";

describe("decodeFloat16", () => {
  it("decodes special values and common numbers accurately", () => {
    expect(decodeFloat16(0x0000)).toBe(0);
    expect(Object.is(decodeFloat16(0x8000), -0)).toBe(true);
    expect(decodeFloat16(0x3c00)).toBe(1);
    expect(decodeFloat16(0xc000)).toBe(-2);
    expect(decodeFloat16(0x3555)).toBeCloseTo(1 / 3, 3);
    expect(decodeFloat16(0x7bff)).toBe(65504);
    expect(decodeFloat16(0x0001)).toBeCloseTo(2 ** -24, 10);
    expect(decodeFloat16(0x7c00)).toBe(Infinity);
    expect(decodeFloat16(0xfc00)).toBe(-Infinity);
    expect(Number.isNaN(decodeFloat16(0x7e00))).toBe(true);
  });
});
