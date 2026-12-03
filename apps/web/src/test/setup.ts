import "@testing-library/jest-dom/vitest";

// jsdom does not implement `window.scrollTo`; provide a no-op stub so route scroll resets stay silent in tests.
window.scrollTo = () => {};
