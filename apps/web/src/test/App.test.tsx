import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LanguageProvider } from "../i18n/LanguageContext";
import { AppRoutes } from "../routes/AppRoutes";

describe("VendraLoop frontend shell", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("renders the home workspace, displays live health status, and switches to Bahasa Melayu", async () => {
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

    await waitFor(() => {
      expect(screen.getByText("Connected")).toBeInTheDocument();
    });

    await user.click(screen.getByRole("button", { name: "Bahasa Melayu" }));
    expect(
      screen.getByRole("heading", {
        name: /rancang setiap lawatan mesin dengan angka yang jelas/i,
      }),
    ).toBeInTheDocument();
    expect(document.documentElement.lang).toBe("ms");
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
        <MemoryRouter initialEntries={["/"]}>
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
