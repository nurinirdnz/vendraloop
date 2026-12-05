import "@testing-library/jest-dom/vitest";
import { afterEach } from "vitest";

// jsdom does not implement `window.scrollTo`; provide a no-op stub so route scroll resets stay silent in tests.
window.scrollTo = () => {};

// Each test starts with empty phone storage (kept stock drafts, ticked shopping items).
afterEach(() => {
  window.localStorage.clear();
});
