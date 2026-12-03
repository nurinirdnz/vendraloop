import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LanguageProvider } from "../i18n/LanguageContext";
import { AppRoutes } from "../routes/AppRoutes";

// This file tests the app shell without accounts: keep Supabase switched off so a
// developer's local .env keys never make it call the real Supabase mid-test.
vi.mock("../lib/env", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/env")>();
  return {
    getFrontendEnv: () => ({
      ...actual.getFrontendEnv(),
      supabaseUrl: "",
      supabaseAnonKey: "",
      isSupabaseConfigured: false,
    }),
  };
});

describe("VendraLoop frontend shell", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("renders the home workspace, switches to Bahasa Melayu, and shows live health status on Settings", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith("/api/v1/health")) {
        return new Response(
          JSON.stringify({
            status: "ok",
            service: "VendraLoop API",
            version: "0.1.0",
            environment: "test",
            timestamp_utc: "2026-12-01T00:00:00Z",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response(
        JSON.stringify({
          status: "ready",
          service: "VendraLoop API",
          version: "0.1.0",
          checks: {
            configuration: { status: "ready", detail: "Loaded." },
            database: { status: "unconfigured", detail: "In-memory test mode." },
            decision_engine_artefacts: { status: "unconfigured", detail: "Cold-start prior." },
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    });

    const user = userEvent.setup();
    render(
      <LanguageProvider>
        <MemoryRouter initialEntries={["/"]}>
          <AppRoutes />
        </MemoryRouter>
      </LanguageProvider>,
    );

    expect(
      screen.getByRole("heading", { name: /plan each machine visit with clear numbers/i }),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Bahasa Melayu" }));
    expect(
      screen.getByRole("heading", { name: /rancang lawatan mesin dengan mudah/i }),
    ).toBeInTheDocument();
    expect(document.documentElement.lang).toBe("ms");

    // Server status now lives on Settings (kept off the owner's Home screen).
    await user.click(screen.getAllByRole("link", { name: "Tetapan" })[0]);
    await waitFor(() => {
      expect(screen.getByText("Bersambung")).toBeInTheDocument();
    });
  });

  it("renders friendly empty states and handles unknown routes cleanly", () => {
    render(
      <LanguageProvider>
        <MemoryRouter initialEntries={["/unknown-path"]}>
          <AppRoutes />
        </MemoryRouter>
      </LanguageProvider>,
    );

    expect(
      screen.getByRole("heading", { name: /we couldn't find that page/i }),
    ).toBeInTheDocument();
  });

  it("displays a friendly error banner when the backend server is unreachable", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("Failed to fetch"));

    render(
      <LanguageProvider>
        <MemoryRouter initialEntries={["/settings"]}>
          <AppRoutes />
        </MemoryRouter>
      </LanguageProvider>,
    );

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(
        /couldn't connect to the vendraloop server/i,
      );
    });
  });
});
