import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, vi } from "vitest";

// jsdom does not implement `window.scrollTo`; provide a no-op stub so route scroll resets stay silent in tests.
window.scrollTo = () => {};

// Each test starts with empty phone storage (kept stock drafts, ticked shopping items).
afterEach(() => {
  window.localStorage.clear();
});

// Tests start with no demo account, whatever a developer's own .env holds;
// demo tests turn it on with `vi.stubEnv`.
beforeEach(() => {
  vi.stubEnv("VITE_DEMO_EMAIL", "");
  vi.stubEnv("VITE_DEMO_PASSWORD", "");
});
