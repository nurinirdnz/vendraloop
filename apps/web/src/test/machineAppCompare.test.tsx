import type { ReactNode } from "react";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MachineAppCompare } from "../features/guide/MachineAppCompare";
import { LanguageProvider, type LanguageCode } from "../i18n/LanguageContext";
import { HomePage } from "../pages/HomePage";
import { HowItWorksPage } from "../pages/HowItWorksPage";

/** Guest Home needs a configured app with nobody signed in. */
vi.mock("../features/auth/useAuth", () => ({
  useAuth: () => ({ isConfigured: true, isLoading: false, user: null }),
}));

function renderWith(ui: ReactNode, language: LanguageCode = "en") {
  return render(
    <MemoryRouter>
      <LanguageProvider initialLanguage={language}>{ui}</LanguageProvider>
    </MemoryRouter>,
  );
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("Already have a machine app? comparison", () => {
  it("starts on the machine app view and switches to VendraLoop's plan, replaying the rise-in once", async () => {
    const user = userEvent.setup();
    const fetch = vi.spyOn(globalThis, "fetch");
    renderWith(<MachineAppCompare />);

    const machineApp = screen.getByRole("button", { name: "Machine app" });
    const vendraloop = screen.getByRole("button", { name: "VendraLoop" });
    expect(machineApp).toHaveAttribute("aria-pressed", "true");
    expect(vendraloop).toHaveAttribute("aria-pressed", "false");

    const sample = screen.getByRole("group", { name: "Machine app example" });
    expect(sample).toHaveAttribute("data-sample", "true");
    expect(within(sample).getByText("Example only")).toBeInTheDocument();
    expect(within(sample).getByText("Slot A3 · Milo: 2 left")).toBeInTheDocument();
    const firstPanel = within(sample).getByText("Slot A3 · Milo: 2 left").closest(".panel-swap");

    await user.click(vendraloop);
    expect(vendraloop).toHaveAttribute("aria-pressed", "true");
    expect(machineApp).toHaveAttribute("aria-pressed", "false");
    const plan = screen.getByRole("group", { name: "VendraLoop example" });
    expect(within(plan).getByText("Visit tomorrow")).toBeInTheDocument();
    expect(within(plan).getByText("Restock cost: RM 85")).toBeInTheDocument();
    expect(within(plan).getByText("Also fix: slot C2 is stuck")).toBeInTheDocument();
    expect(within(plan).queryByText("Slot A3 · Milo: 2 left")).not.toBeInTheDocument();

    // A new panel is mounted (so the one-shot animation plays again) inside the same live region.
    const newPanel = within(plan).getByText("Visit tomorrow").closest(".panel-swap");
    expect(newPanel).not.toBe(firstPanel);
    expect(newPanel?.parentElement).toHaveAttribute("aria-live", "polite");

    // Pressing the active button again changes nothing.
    await user.click(vendraloop);
    expect(within(plan).getByText("Visit tomorrow").closest(".panel-swap")).toBe(newPanel);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("speaks Bahasa Melayu with the app's own words", async () => {
    const user = userEvent.setup();
    renderWith(<MachineAppCompare />, "ms");
    expect(screen.getByText("Slot B1 · 100Plus: tinggal 0")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "VendraLoop" }));
    const plan = screen.getByRole("group", { name: "Contoh VendraLoop" });
    expect(within(plan).getByText("Pergi esok")).toBeInTheDocument();
    expect(within(plan).getByText("Kos isi stok: RM 85")).toBeInTheDocument();
    expect(screen.getByText(/boleh dimuat naik di Peta/)).toBeInTheDocument();
  });
});

describe("Where the comparison appears", () => {
  it("sits between the machine welcome and the tool guide on guest Home", () => {
    renderWith(<HomePage />);
    const section = screen.getByRole("region", { name: "Already have a machine app?" });
    expect(section).toHaveAttribute("data-reveal", "");
    const guide = screen.getByRole("region", { name: "What VendraLoop does for you" });
    expect(section.compareDocumentPosition(guide) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(section).getByRole("button", { name: "Machine app" })).toBeInTheDocument();
  });

  it("is the first topic on How VendraLoop works, in both languages", () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("offline in tests"));
    const { unmount } = renderWith(<HowItWorksPage />);
    const nav = screen.getByRole("navigation", { name: "On this page" });
    const first = within(nav).getAllByRole("link")[0];
    expect(first).toHaveTextContent("Machine apps");
    expect(first).toHaveAttribute("href", "#how-machine-apps");
    expect(screen.getByRole("heading", { level: 2, name: "Already have a machine app?" }).closest("section"))
      .toHaveAttribute("id", "how-machine-apps");
    unmount();

    renderWith(<HowItWorksPage />, "ms");
    expect(within(screen.getByRole("navigation", { name: "Dalam halaman ini" })).getAllByRole("link")[0])
      .toHaveTextContent("Aplikasi mesin");
    expect(screen.getByRole("heading", { level: 2, name: "Mesin anda sudah ada aplikasi?" })).toBeInTheDocument();
  });
});
