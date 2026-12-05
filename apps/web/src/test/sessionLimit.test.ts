import { describe, expect, it } from "vitest";
import { MAX_SIGNED_IN_MS, isSignInTooOld, passwordSignInMs } from "../lib/supabase";

const SIGNED_IN_MS = Date.parse("2026-12-01T09:00:00.000Z");
const SIGNED_IN_SECONDS = SIGNED_IN_MS / 1000;
const ONE_HOUR_MS = 60 * 60 * 1000;

/** Builds a fake access token (header.payload.signature) with these claims. */
function token(claims: object): string {
  const payload = btoa(JSON.stringify(claims)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  return `eyJhbGciOiJIUzI1NiJ9.${payload}.signature`;
}

function sessionSignedInAt(seconds: number): { access_token: string } {
  return { access_token: token({ amr: [{ method: "password", timestamp: seconds }] }) };
}

describe("passwordSignInMs (this device's password sign-in time)", () => {
  it("reads the password time from the token, in ms", () => {
    expect(passwordSignInMs(sessionSignedInAt(SIGNED_IN_SECONDS).access_token)).toBe(SIGNED_IN_MS);
  });

  it("ignores other sign-in methods and uses the latest password time", () => {
    const later = SIGNED_IN_SECONDS + 3600;
    const accessToken = token({
      amr: [
        { method: "otp", timestamp: later + 3600 },
        { method: "password", timestamp: SIGNED_IN_SECONDS },
        { method: "password", timestamp: later },
      ],
    });
    expect(passwordSignInMs(accessToken)).toBe(later * 1000);
  });

  it("returns null for a missing or broken token or claim", () => {
    expect(passwordSignInMs(undefined)).toBeNull();
    expect(passwordSignInMs("not-a-token")).toBeNull();
    expect(passwordSignInMs("a.%%%.c")).toBeNull();
    expect(passwordSignInMs(token({}))).toBeNull();
    expect(passwordSignInMs(token({ amr: [{ method: "otp", timestamp: SIGNED_IN_SECONDS }] }))).toBeNull();
    expect(passwordSignInMs(token({ amr: [{ method: "password", timestamp: "yesterday" }] }))).toBeNull();
  });
});

describe("isSignInTooOld (one-day sign-out on this device)", () => {
  it("keeps a sign-in from earlier today", () => {
    expect(isSignInTooOld(sessionSignedInAt(SIGNED_IN_SECONDS), SIGNED_IN_MS + ONE_HOUR_MS)).toBe(false);
  });

  it("keeps a sign-in that is exactly one day old", () => {
    expect(isSignInTooOld(sessionSignedInAt(SIGNED_IN_SECONDS), SIGNED_IN_MS + MAX_SIGNED_IN_MS)).toBe(false);
  });

  it("signs out once the sign-in is more than one day old", () => {
    expect(isSignInTooOld(sessionSignedInAt(SIGNED_IN_SECONDS), SIGNED_IN_MS + MAX_SIGNED_IN_MS + 1)).toBe(true);
  });

  it("signs this phone out even after the owner signed in on another device today", () => {
    // The account-wide sign-in time is fresh (laptop, today), but this phone's
    // password sign-in in the token is more than a day old.
    const now = SIGNED_IN_MS + MAX_SIGNED_IN_MS + ONE_HOUR_MS;
    const phoneSession = {
      ...sessionSignedInAt(SIGNED_IN_SECONDS),
      user: { last_sign_in_at: new Date(now - ONE_HOUR_MS).toISOString() },
    };
    expect(isSignInTooOld(phoneSession, now)).toBe(true);
  });

  it("never signs out on a missing or broken time", () => {
    expect(isSignInTooOld({ access_token: "" }, SIGNED_IN_MS)).toBe(false);
    expect(isSignInTooOld({ access_token: token({ amr: "broken" }) }, SIGNED_IN_MS)).toBe(false);
  });
});
