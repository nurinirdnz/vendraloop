import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { LanguageProvider } from "../i18n/LanguageContext";
import type { LanguageCode } from "../i18n/LanguageContext";
import type { HealthIssueRow, MachineWithSlots, SlotRow } from "../lib/supabase";
import { MachinesPage } from "../pages/MachinesPage";

const SESSION = { access_token: "token", user: { id: "owner-1", email: "ali@gmail.com" } };

const mocks = vi.hoisted(() => ({
  listOwnerMachines: vi.fn(),
  listOpenHealthIssues: vi.fn(),
}));

vi.mock("../lib/supabase", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/supabase")>();
  return {
    ...actual,
    getSupabaseClient: () => ({
      auth: {
        getSession: () => Promise.resolve({ data: { session: SESSION } }),
        onAuthStateChange: (callback: (event: string, value: unknown) => void) => {
          callback("INITIAL_SESSION", SESSION);
          return { data: { subscription: { unsubscribe: () => undefined } } };
        },
      },
      // Repair contact and customer report reads: nothing saved.
      from: () => ({
        select: () => ({
          eq: () => ({ maybeSingle: () => Promise.resolve({ data: null, error: null }) }),
        }),
      }),
    }),
    listOwnerMachines: mocks.listOwnerMachines,
    listOpenHealthIssues: mocks.listOpenHealthIssues,
  };
});

function slot(id: string, machineId: string, stock: number): SlotRow {
  return {
    id,
    machine_id: machineId,
    selection_code: id,
    sku_code: `SKU-${id}`,
    product_name: `Item ${id}`,
    category: "coffee_tea",
    capacity: 10,
    current_stock: stock,
    wholesale_cost_rm: 2,
    retail_price_rm: 4.5,
    empty_earlier_flag: false,
  };
}

function machine(id: string, name: string, location: string, slots: SlotRow[]): MachineWithSlots {
  return {
    id,
    machine_code: id.toUpperCase(),
    name,
    location_name: location,
    district: "Shah Alam",
    status: "active",
    created_at: "2026-12-01T00:00:00.000Z",
    stock_checked_at: new Date().toISOString(),
    lat: null,
    lng: null,
    slots,
  };
}

const WARM_FRIDGE: HealthIssueRow = {
  id: "issue-1",
  machine_id: "m1",
  issue_type: "cooling",
  severity: "high",
  status: "open",
  description: "Fridge feels warm (owner 1-tap report)",
  reported_at: "2026-12-05T02:00:00.000Z",
};

const TWO_MACHINES = [
  machine("m1", "UiTM Library", "Blok A", [slot("a1", "m1", 0), slot("a2", "m1", 6)]),
  machine("m2", "Section 7 Shop", "Seksyen 7", [slot("b1", "m2", 8)]),
];

function renderPage(initialLanguage: LanguageCode = "en") {
  return render(
    <LanguageProvider initialLanguage={initialLanguage}>
      <MemoryRouter>
        <MachinesPage />
      </MemoryRouter>
    </LanguageProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.listOpenHealthIssues.mockImplementation((machineId: string) =>
    Promise.resolve(machineId === "m1" ? [WARM_FRIDGE] : []),
  );
});

describe("Machines page tile grid", () => {
  it("shows a tile per machine with its name, place and stock in words, and no card until one is tapped", async () => {
    mocks.listOwnerMachines.mockResolvedValue(TWO_MACHINES);
    renderPage();

    const grid = await screen.findByRole("list", { name: "Your machines" });
    const library = within(grid).getByRole("button", { name: /^UiTM Library/ });
    expect(library).toHaveTextContent("Blok A");
    expect(library).toHaveTextContent("2 items");
    expect(library).toHaveTextContent("Empty: 1");
    // The machine with an empty item comes first in the grid.
    expect(within(grid).getAllByRole("button")[0]).toBe(library);
    expect(library).toHaveAttribute("aria-expanded", "false");
    expect(within(grid).getByRole("button", { name: /^Section 7 Shop/ })).toHaveTextContent("Stock sufficient");

    expect(screen.getByText("Tap a machine to see its stock, problems and QR sticker.")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "UiTM Library" })).not.toBeInTheDocument();
  });

  it("opens only the tapped machine, then goes back to the grid", async () => {
    mocks.listOwnerMachines.mockResolvedValue(TWO_MACHINES);
    const user = userEvent.setup();
    renderPage();

    const tile = await screen.findByRole("button", { name: /^Section 7 Shop/ });
    await user.click(tile);

    expect(await screen.findByRole("heading", { name: "Section 7 Shop" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "UiTM Library" })).not.toBeInTheDocument();
    expect(tile).toHaveAttribute("aria-expanded", "true");
    expect(screen.queryByText("Tap a machine to see its stock, problems and QR sticker.")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "All machines" }));
    expect(document.activeElement).toBe(tile.closest("li"));
  });

  it("shows the card straight away, without a grid, for an owner with one machine", async () => {
    mocks.listOwnerMachines.mockResolvedValue([TWO_MACHINES[0]]);
    renderPage();

    expect(await screen.findByRole("heading", { name: "UiTM Library" })).toBeInTheDocument();
    expect(screen.queryByRole("list", { name: "Your machines" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "All machines" })).not.toBeInTheDocument();
  });

  it("splits a machine into Stock, Problems and QR sticker tabs, with the problem count on its tab", async () => {
    mocks.listOwnerMachines.mockResolvedValue([TWO_MACHINES[0]]);
    const user = userEvent.setup();
    renderPage();

    const stockTab = await screen.findByRole("tab", { name: "Stock" });
    expect(stockTab).toHaveAttribute("aria-selected", "true");
    // The badge loads with the problem list; the tab reads "Problems: 1".
    const problemsTab = await screen.findByRole("tab", { name: /^Problems\W*1$/ });

    await user.click(problemsTab);
    expect(problemsTab).toHaveAttribute("aria-selected", "true");
    expect(await screen.findByText("Warm fridge")).toBeVisible();

    // Arrow keys move between tabs, as in any tab list.
    await user.keyboard("{ArrowRight}");
    expect(screen.getByRole("tab", { name: "QR sticker" })).toHaveAttribute("aria-selected", "true");
  });

  it("uses Bahasa Melayu on the tiles and tabs", async () => {
    mocks.listOwnerMachines.mockResolvedValue(TWO_MACHINES);
    const user = userEvent.setup();
    renderPage("ms");

    const grid = await screen.findByRole("list", { name: "Mesin anda" });
    const library = within(grid).getByRole("button", { name: /^UiTM Library/ });
    expect(library).toHaveTextContent("2 barang");
    expect(library).toHaveTextContent("Habis: 1");
    expect(within(grid).getByRole("button", { name: /^Section 7 Shop/ })).toHaveTextContent("Stok mencukupi");

    await user.click(library);
    expect(await screen.findByRole("tab", { name: "Stok" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Pelekat QR" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Semua mesin" })).toBeInTheDocument();
  });
});
