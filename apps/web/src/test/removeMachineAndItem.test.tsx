import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { LanguageProvider } from "../i18n/LanguageContext";
import type { MachineWithSlots, SlotRow } from "../lib/supabase";
import { MachinesPage } from "../pages/MachinesPage";

const SESSION = { access_token: "token", user: { id: "owner-1", email: "ali@gmail.com" } };

const mocks = vi.hoisted(() => ({
  listOwnerMachines: vi.fn(),
  deleteSlot: vi.fn(),
  deleteMachine: vi.fn(),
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
      // Repair contact and problem list reads: nothing saved.
      from: () => ({
        select: () => ({
          eq: () => ({ maybeSingle: () => Promise.resolve({ data: null, error: null }) }),
        }),
      }),
    }),
    listOwnerMachines: mocks.listOwnerMachines,
    listOpenHealthIssues: () => Promise.resolve([]),
    deleteSlot: mocks.deleteSlot,
    deleteMachine: mocks.deleteMachine,
  };
});

function slot(id: string, name: string, code: string): SlotRow {
  return {
    id,
    machine_id: "machine-1",
    selection_code: code,
    sku_code: `SKU-${code}`,
    product_name: name,
    category: "coffee_tea",
    capacity: 10,
    current_stock: 5,
    wholesale_cost_rm: 2,
    retail_price_rm: 4.5,
    empty_earlier_flag: false,
  };
}

function machine(id: string, name: string, slots: SlotRow[]): MachineWithSlots {
  return {
    id,
    machine_code: "VM-01",
    name,
    location_name: "Blok A",
    district: "Shah Alam",
    status: "active",
    created_at: "2026-12-01T00:00:00.000Z",
    stock_checked_at: new Date().toISOString(),
    lat: null,
    lng: null,
    slots,
  };
}

function renderPage() {
  return render(
    <LanguageProvider>
      <MemoryRouter>
        <MachinesPage />
      </MemoryRouter>
    </LanguageProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("Remove an item or a machine", () => {
  it("asks first, then removes one item and keeps the others", async () => {
    mocks.listOwnerMachines.mockResolvedValue([
      machine("machine-1", "UiTM Library", [
        slot("s1", "Iced Coffee", "A1"),
        slot("s2", "Mineral Water", "A2"),
      ]),
    ]);
    mocks.deleteSlot.mockResolvedValue(undefined);
    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole("button", { name: "Change Iced Coffee" }));
    await user.click(screen.getByRole("button", { name: "Remove this item" }));
    expect(screen.getByText("Remove Iced Coffee from this machine?")).toBeInTheDocument();
    expect(mocks.deleteSlot).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Yes, remove item" }));
    await waitFor(() => expect(mocks.deleteSlot).toHaveBeenCalledWith("s1"));
    expect(await screen.findByText("Iced Coffee removed.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Remove one Iced Coffee" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Remove one Mineral Water" })).toBeInTheDocument();
  });

  it("does nothing when the owner taps Keep it", async () => {
    mocks.listOwnerMachines.mockResolvedValue([
      machine("machine-1", "UiTM Library", [slot("s1", "Iced Coffee", "A1")]),
    ]);
    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole("button", { name: "Remove this machine" }));
    expect(
      screen.getByText(/This deletes the machine with all its items, stock, sales and refill records/),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Keep it" }));

    expect(mocks.deleteMachine).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Remove this machine" })).toHaveFocus();
  });

  it("removes a machine after the second tap and says so; a failure keeps it with a message", async () => {
    mocks.listOwnerMachines.mockResolvedValue([
      machine("machine-1", "UiTM Library", [slot("s1", "Iced Coffee", "A1")]),
      machine("machine-2", "Section 7 Shop", [slot("s9", "Teh Tarik", "A1")]),
    ]);
    mocks.deleteMachine.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce(undefined);
    const user = userEvent.setup();
    renderPage();

    // With two machines, the card opens from its tile in the grid.
    await user.click(await screen.findByRole("button", { name: /^UiTM Library/ }));
    await screen.findByRole("heading", { name: "UiTM Library" });
    const card = document.getElementById("machine-machine-1");
    if (!card) throw new Error("machine card not found");
    await user.click(within(card).getByRole("button", { name: "Remove this machine" }));
    await user.click(within(card).getByRole("button", { name: "Yes, remove machine" }));
    expect(
      await within(card).findByText("We couldn't remove this machine. Please try again."),
    ).toBeInTheDocument();

    await user.click(within(card).getByRole("button", { name: "Yes, remove machine" }));
    expect(await screen.findByText("UiTM Library removed.")).toBeInTheDocument();
    expect(mocks.deleteMachine).toHaveBeenLastCalledWith("machine-1");
    expect(screen.queryByRole("heading", { name: "UiTM Library" })).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Section 7 Shop" })).toBeInTheDocument();
  });
});
