import { beforeEach, describe, expect, it, vi } from "vitest";
import { clearAllStockDrafts, writeStockDraft } from "../features/machines/stockDraft";

type AuthListener = (event: string, session: null) => void;

const mocks = vi.hoisted(() => ({ listeners: [] as AuthListener[] }));

vi.mock("../lib/env", () => ({
  getFrontendEnv: () => ({
    apiBaseUrl: "http://localhost:8000",
    supabaseUrl: "https://example.supabase.co",
    supabaseAnonKey: "public-anon-key",
    isSupabaseConfigured: true,
  }),
}));

vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({
    auth: {
      onAuthStateChange: (listener: AuthListener) => {
        mocks.listeners.push(listener);
        return { data: { subscription: { unsubscribe: vi.fn() } } };
      },
    },
  }),
}));

const DRAFT = '[{"slotId":"slot-1","stock":3,"emptyEarlier":false,"savedStock":5,"savedEmptyEarlier":false}]';
const DRAFT_KEY_A = "vendraloop:stock-draft:machine-a";
const DRAFT_KEY_B = "vendraloop:stock-draft:machine-b";
const OTHER_KEY = "vendraloop:shopping-ticks:2026-12-05";

function emit(event: string): void {
  mocks.listeners.forEach((listener) => listener(event, null));
}

beforeEach(() => {
  writeStockDraft("machine-a", DRAFT);
  writeStockDraft("machine-b", DRAFT);
  window.localStorage.setItem(OTHER_KEY, "{}");
});

describe("clearAllStockDrafts", () => {
  it("removes every machine's unsaved counts and keeps other saved data", () => {
    clearAllStockDrafts();
    expect(window.localStorage.getItem(DRAFT_KEY_A)).toBeNull();
    expect(window.localStorage.getItem(DRAFT_KEY_B)).toBeNull();
    expect(window.localStorage.getItem(OTHER_KEY)).toBe("{}");
  });

  it("does nothing when there are no unsaved counts", () => {
    window.localStorage.clear();
    expect(() => clearAllStockDrafts()).not.toThrow();
    expect(window.localStorage.length).toBe(0);
  });
});

describe("Sign-out clears unsaved counts on this phone", () => {
  it("clears the counts when the owner is signed out", async () => {
    const { getSupabaseClient } = await import("../lib/supabase");
    getSupabaseClient();
    emit("SIGNED_OUT");
    expect(window.localStorage.getItem(DRAFT_KEY_A)).toBeNull();
    expect(window.localStorage.getItem(DRAFT_KEY_B)).toBeNull();
    expect(window.localStorage.getItem(OTHER_KEY)).toBe("{}");
  });

  it("keeps the counts on sign-in and token refresh", async () => {
    const { getSupabaseClient } = await import("../lib/supabase");
    getSupabaseClient();
    emit("SIGNED_IN");
    emit("TOKEN_REFRESHED");
    expect(window.localStorage.getItem(DRAFT_KEY_A)).toBe(DRAFT);
    expect(window.localStorage.getItem(DRAFT_KEY_B)).toBe(DRAFT);
  });
});
