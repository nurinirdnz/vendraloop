import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

import { LanguageProvider } from "../i18n/LanguageContext";
import { HomePage } from "../pages/HomePage";
import { SettingsPage } from "../pages/SettingsPage";

const mocks = vi.hoisted(() => ({ signOut: vi.fn() }));

vi.mock("../features/auth/useAuth", () => ({
  useAuth: () => ({
    isConfigured: true,
    isLoading: false,
    session: null,
    user: { id: "owner-1", email: "owner@example.com" },
  }),
}));

vi.mock("../lib/supabase", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/supabase")>();
  return { ...actual, getSupabaseClient: () => ({ auth: { signOut: mocks.signOut } }) };
});

// Home's plan card and the server check have their own tests; keep this one on the account card.
vi.mock("../features/decision/NextVisitCard", () => ({ NextVisitCard: () => null }));
vi.mock("../features/health/SystemHealthPanel", () => ({ SystemHealthPanel: () => null }));
vi.mock("../features/notifications/NotificationSettings", () => ({ NotificationSettings: () => null }));

function renderPage(page: React.ReactElement) {
  return render(
    <LanguageProvider>
      <MemoryRouter>{page}</MemoryRouter>
    </LanguageProvider>,
  );
}

describe("Owner account card lives on Settings", () => {
  it("is not on Home once the owner is signed in", () => {
    renderPage(<HomePage />);
    expect(screen.queryByRole("heading", { name: "Owner account" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Sign out" })).not.toBeInTheDocument();
  });

  it("shows the email last on Settings and signs out when tapped", async () => {
    mocks.signOut.mockResolvedValue({ error: null });
    renderPage(<SettingsPage />);

    const headings = screen.getAllByRole("heading", { level: 2 });
    expect(headings[headings.length - 1]).toHaveTextContent("Owner account");
    expect(screen.getByText(/owner@example\.com/)).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Go to my machines" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
    await waitFor(() => expect(mocks.signOut).toHaveBeenCalledTimes(1));
  });

  it("says so when sign out fails, and keeps the button", async () => {
    mocks.signOut.mockResolvedValue({ error: { message: "network" } });
    renderPage(<SettingsPage />);

    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Sign out" })).toBeEnabled();
  });
});
