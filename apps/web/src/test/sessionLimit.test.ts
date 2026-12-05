import { describe, expect, it } from "vitest";
import { MAX_SIGNED_IN_MS, isSignInTooOld } from "../lib/supabase";

const SIGNED_IN_AT = "2026-12-01T09:00:00.000Z";
const SIGNED_IN_MS = Date.parse(SIGNED_IN_AT);

describe("isSignInTooOld (one-day sign-out)", () => {
  it("keeps a sign-in from earlier today", () => {
    expect(isSignInTooOld(SIGNED_IN_AT, SIGNED_IN_MS + 60 * 60 * 1000)).toBe(false);
  });

  it("keeps a sign-in that is exactly one day old", () => {
    expect(isSignInTooOld(SIGNED_IN_AT, SIGNED_IN_MS + MAX_SIGNED_IN_MS)).toBe(false);
  });

  it("signs out once the sign-in is more than one day old", () => {
    expect(isSignInTooOld(SIGNED_IN_AT, SIGNED_IN_MS + MAX_SIGNED_IN_MS + 1)).toBe(true);
  });

  it("never signs out on a missing or broken time", () => {
    expect(isSignInTooOld(undefined, SIGNED_IN_MS)).toBe(false);
    expect(isSignInTooOld("not a date", SIGNED_IN_MS)).toBe(false);
  });
});
