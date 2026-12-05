import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { MachineVisit } from "../features/decision/loadMachinePlans";
import { MachineList } from "../features/machines/MachineList";
import {
  applySuggestions,
  buildRefillChanges,
  findCapacityAsks,
  findLeftovers,
  initialRefillRows,
  refillTotals,
  suggestionsBySlot,
} from "../features/machines/refill";
import { LanguageProvider } from "../i18n/LanguageContext";
import { splitStockChange, type MachineWithSlots, type SlotRow } from "../lib/supabase";
import type { SlotDecision } from "../types/api";

const db = vi.hoisted(() => ({
  saveStockUpdate: vi.fn<(ownerId: string, machineId: string, changes: unknown[]) => Promise<string>>(),
  updateSlotDetails: vi.fn(),
  listOpenHealthIssues: vi.fn(),
  reportHealthIssue: vi.fn(),
  resolveHealthIssue: vi.fn(),
}));

vi.mock("../lib/supabase", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/supabase")>();
  return { ...actual, ...db };
});

const plans = vi.hoisted(() => ({
  loadMachinePlan: vi.fn<(ownerId: string, machine: unknown) => Promise<MachineVisit>>(),
  loadMachinePlans: vi.fn(),
}));

vi.mock("../features/decision/loadMachinePlans", () => plans);

const CHECKED_AT = "2026-12-05T02:00:00.000Z";

function slot(overrides: Partial<SlotRow>): SlotRow {
  return {
    id: "s1",
    machine_id: "m1",
    selection_code: "A1",
    sku_code: "SKU-MILO",
    product_name: "Milo",
    category: "chilled_beverage",
    capacity: 10,
    current_stock: 4,
    wholesale_cost_rm: 1.5,
    retail_price_rm: 3,
    empty_earlier_flag: false,
    ...overrides,
  };
}

const MILO = slot({});
const SPRITE = slot({
  id: "s2",
  selection_code: "A2",
  sku_code: "SKU-SPRITE",
  product_name: "Sprite",
  capacity: 8,
  current_stock: 8,
  wholesale_cost_rm: 1.2,
});

function decision(sku: string, qty: number): SlotDecision {
  return { sku_code: sku, recommended_restock_qty: qty } as SlotDecision;
}

function visit(decisions: SlotDecision[]): MachineVisit {
  return { plan: { slot_decisions: decisions } } as unknown as MachineVisit;
}

const MACHINE: MachineWithSlots = {
  id: "m1",
  machine_code: "VM-01",
  name: "UiTM Library",
  location_name: "UiTM Shah Alam",
  district: "Shah Alam",
  status: "active",
  created_at: "2026-12-01T00:00:00.000Z",
  stock_checked_at: new Date().toISOString(),
  slots: [MILO, SPRITE],
};

/** Renders the Machines list and applies saved slots like the Machines page does. */
function renderMachines(language: "en" | "ms" = "en") {
  let machine = MACHINE;
  const view = render(<Page />);
  function Page() {
    return (
      <MemoryRouter>
        <LanguageProvider initialLanguage={language}>
          <MachineList
            ownerId="owner-1"
            machines={[machine]}
            onSlotRemoved={() => undefined}
            onMachineRemoved={() => undefined}
            onSlotsChanged={(_id, saved) => {
              const byId = new Map(saved.map((item) => [item.id, item]));
              machine = { ...machine, slots: machine.slots.map((item) => byId.get(item.id) ?? item) };
              view.rerender(<Page />);
            }}
          />
        </LanguageProvider>
      </MemoryRouter>
    );
  }
  return view;
}

function refillCard(product: string): HTMLElement {
  const panel = screen.getByRole("region", { name: "Complete refill" });
  const label = within(panel).getByText(product, { selector: "span" });
  const card = label.closest("li");
  if (!card) throw new Error(`No refill card for ${product}`);
  return card;
}

describe("splitStockChange", () => {
  it("records what sold and what was put in from one refill", () => {
    expect(splitStockChange({ slot: slot({ current_stock: 7 }), countedStock: 4, newStock: 10, emptyEarlier: false })).toEqual({
      unitsSold: 3,
      refillFrom: 4,
      unitsAdded: 6,
    });
    // Found more than saved: someone else refilled, so nothing sold and the refill starts from the saved count.
    expect(splitStockChange({ slot: slot({ current_stock: 7 }), countedStock: 9, newStock: 10, emptyEarlier: false })).toEqual({
      unitsSold: 0,
      refillFrom: 7,
      unitsAdded: 3,
    });
  });

  it("works as before for a normal stock update", () => {
    expect(splitStockChange({ slot: slot({ current_stock: 7 }), newStock: 5, emptyEarlier: false })).toEqual({
      unitsSold: 2,
      refillFrom: 5,
      unitsAdded: 0,
    });
    expect(splitStockChange({ slot: slot({ current_stock: 7 }), newStock: 9, emptyEarlier: false })).toEqual({
      unitsSold: 0,
      refillFrom: 7,
      unitsAdded: 2,
    });
  });
});

describe("refill helpers", () => {
  const slots = [MILO, SPRITE];

  it("matches suggestions by product and never shows a missing one as 0", () => {
    const found = suggestionsBySlot(slots, [decision("SKU-MILO", 6.4)]);
    expect(found.get("s1")).toBe(6);
    expect(found.has("s2")).toBe(false);
  });

  it("pre-fills only what fits, and skips slots the owner already changed", () => {
    const suggestions = new Map([["s1", 10], ["s2", 3]]);
    const rows = applySuggestions(slots, initialRefillRows(slots), suggestions, new Set(["s2"]));
    expect(rows.s1).toEqual({ left: 4, putIn: 6, full: false });
    expect(rows.s2).toEqual({ left: 8, putIn: 0, full: false });
  });

  it("builds one change per slot, with totals, leftovers and capacity asks", () => {
    const rows = {
      s1: { left: 3, putIn: 3, full: true },
      s2: { left: 8, putIn: 0, full: false },
    };
    expect(buildRefillChanges(slots, rows)).toEqual([
      { slot: MILO, countedStock: 3, newStock: 6, emptyEarlier: false },
    ]);
    expect(refillTotals(slots, rows)).toEqual({ count: 3, costRm: 4.5 });
    expect(findLeftovers(slots, rows, new Map([["s1", 6]]))).toEqual([{ slot: MILO, qty: 3 }]);
    expect(findCapacityAsks(slots, rows)).toEqual([{ slot: MILO, fit: 6 }]);
  });

  it("does not ask about capacity when the slot is really full or empty", () => {
    expect(findCapacityAsks([MILO], { s1: { left: 4, putIn: 6, full: true } })).toEqual([]);
    expect(findCapacityAsks([MILO], { s1: { left: 0, putIn: 0, full: true } })).toEqual([]);
  });
});

describe("Complete refill (#9)", () => {
  beforeEach(() => {
    db.saveStockUpdate.mockReset().mockResolvedValue(CHECKED_AT);
    db.updateSlotDetails.mockReset();
    db.listOpenHealthIssues.mockReset().mockResolvedValue([]);
    plans.loadMachinePlan.mockReset().mockResolvedValue(
      visit([decision("SKU-MILO", 10), decision("SKU-SPRITE", 0)]),
    );
  });

  it("starts from the suggestion, saves what was really put in, then offers to fix the capacity", async () => {
    renderMachines();
    fireEvent.click(screen.getByRole("button", { name: "Complete refill" }));

    // 10 suggested, but only 6 fit (4 left of 10), so "Put in" starts at 6.
    const milo = await waitFor(() => {
      const card = refillCard("Milo");
      expect(within(card).getByText("Suggested: 10")).toBeInTheDocument();
      return card;
    });
    expect(within(milo).getByText("After refill: 10 of 10")).toBeInTheDocument();

    // Only 2 more fit: the slot is full at 6.
    for (let i = 0; i < 4; i += 1) {
      fireEvent.click(within(milo).getByRole("button", { name: "Put in one less: Milo" }));
    }
    fireEvent.click(within(milo).getByRole("checkbox", { name: "Slot is full now" }));
    expect(within(milo).getByText("After refill: 6 of 10")).toBeInTheDocument();
    expect(screen.getByText("Total put in: 2 items, cost RM 3.00")).toBeInTheDocument();
    expect(screen.getByText("Milo: 8")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Save refill" }));

    expect(
      await screen.findByText("Refill saved. Stock and your next visit are updated."),
    ).toBeInTheDocument();
    expect(db.saveStockUpdate).toHaveBeenCalledWith("owner-1", "m1", [
      { slot: MILO, countedStock: 4, newStock: 6, emptyEarlier: false },
    ]);
    expect(screen.getByRole("link", { name: "See next visit on Home" })).toHaveAttribute("href", "/");

    db.updateSlotDetails.mockResolvedValue({ ...MILO, current_stock: 6, capacity: 6 });
    fireEvent.click(screen.getByRole("button", { name: "Change to 6" }));
    expect(await screen.findByText("Milo now holds 6.")).toBeInTheDocument();
    expect(db.updateSlotDetails).toHaveBeenCalledWith("s1", {
      product_name: "Milo",
      category: "chilled_beverage",
      capacity: 6,
      wholesale_cost_rm: 1.5,
      retail_price_rm: 3,
    });

    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(screen.queryByRole("region", { name: "Complete refill" })).not.toBeInTheDocument();
    // The stock grid shows the new stock and capacity.
    expect(screen.getByText("of 6")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Complete refill" })).toHaveFocus();
  });

  it("records a lower count found at the machine together with the refill", async () => {
    renderMachines();
    fireEvent.click(screen.getByRole("button", { name: "Complete refill" }));
    const milo = await waitFor(() => {
      const card = refillCard("Milo");
      expect(within(card).getByText("Suggested: 10")).toBeInTheDocument();
      return card;
    });
    // Only 3 were left (not 4): one more fits, so "Put in" can go up to 7.
    fireEvent.click(within(milo).getByRole("button", { name: "One less left: Milo" }));
    fireEvent.click(within(milo).getByRole("button", { name: "Put in one more: Milo" }));
    expect(within(milo).getByText("After refill: 10 of 10")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Save refill" }));

    await screen.findByText("Refill saved. Stock and your next visit are updated.");
    expect(db.saveStockUpdate).toHaveBeenCalledWith("owner-1", "m1", [
      { slot: MILO, countedStock: 3, newStock: 10, emptyEarlier: false },
    ]);
    expect(screen.queryByText("Does this slot hold fewer than we think?")).not.toBeInTheDocument();
  });

  it("still works when suggestions can't be loaded, and needs a change before saving", async () => {
    plans.loadMachinePlan.mockRejectedValue(new Error("server asleep"));
    renderMachines();
    fireEvent.click(screen.getByRole("button", { name: "Complete refill" }));

    expect(
      await screen.findByText(
        "Suggested amounts are not available right now. You can still enter what you put in.",
      ),
    ).toBeInTheDocument();
    const milo = refillCard("Milo");
    expect(within(milo).getByText("Suggested: not available")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save refill" })).toBeDisabled();
    expect(screen.getByText("Change an amount to save your refill.")).toBeInTheDocument();

    fireEvent.click(within(milo).getByRole("button", { name: "Put in one more: Milo" }));
    expect(screen.getByRole("button", { name: "Save refill" })).toBeEnabled();
  });

  it("keeps everything as entered and says so when saving fails", async () => {
    db.saveStockUpdate.mockRejectedValue(new Error("offline"));
    renderMachines();
    fireEvent.click(screen.getByRole("button", { name: "Complete refill" }));
    await waitFor(() => expect(within(refillCard("Milo")).getByText("Suggested: 10")).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: "Save refill" }));

    expect(
      await screen.findByText("We couldn't save your refill. Nothing was changed. Please try again."),
    ).toBeInTheDocument();
    expect(within(refillCard("Milo")).getByText("After refill: 10 of 10")).toBeInTheDocument();
    expect(screen.getByText("of 10")).toBeInTheDocument();
  });

  it("shows the refill in Bahasa Melayu", async () => {
    renderMachines("ms");
    fireEvent.click(screen.getByRole("button", { name: "Selesai isi stok" }));
    expect(await screen.findByText("Cadangan: 10")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Simpan isian" })).toBeInTheDocument();
  });
});

describe("Change item (#9)", () => {
  beforeEach(() => {
    db.updateSlotDetails.mockReset();
    db.listOpenHealthIssues.mockReset().mockResolvedValue([]);
  });

  it("fixes how many fit, but never below the stock in the slot now", async () => {
    renderMachines();
    fireEvent.click(screen.getByRole("button", { name: "Change Milo" }));

    const capacity = screen.getByLabelText("Capacity (units)");
    expect(capacity).toHaveValue("10");
    expect(screen.queryByLabelText("Slot code")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Stock now (units)")).not.toBeInTheDocument();

    fireEvent.change(capacity, { target: { value: "3" } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(
      await screen.findByText("This slot has 4 now, so it must hold at least 4."),
    ).toBeInTheDocument();
    expect(db.updateSlotDetails).not.toHaveBeenCalled();

    db.updateSlotDetails.mockResolvedValue({ ...MILO, product_name: "Milo Kotak", capacity: 12 });
    fireEvent.change(capacity, { target: { value: "12" } });
    fireEvent.change(screen.getByLabelText("Product name"), { target: { value: "Milo Kotak" } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));

    expect(await screen.findByText("Milo Kotak updated.")).toBeInTheDocument();
    expect(db.updateSlotDetails).toHaveBeenCalledWith("s1", {
      product_name: "Milo Kotak",
      category: "chilled_beverage",
      capacity: 12,
      wholesale_cost_rm: 1.5,
      retail_price_rm: 3,
    });
    expect(screen.getByText("of 12")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Change Milo Kotak" })).toHaveFocus();
  });

  it("keeps the form open and says so when saving fails", async () => {
    db.updateSlotDetails.mockRejectedValue(new Error("offline"));
    renderMachines();
    fireEvent.click(screen.getByRole("button", { name: "Change Sprite" }));
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));

    expect(
      await screen.findByText("We couldn't save these changes. Please try again."),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Product name")).toHaveValue("Sprite");

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByLabelText("Product name")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Change Sprite" })).toHaveFocus();
  });
});
