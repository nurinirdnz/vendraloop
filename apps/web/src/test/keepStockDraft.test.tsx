import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SlotGrid } from "../features/machines/SlotGrid";
import { loadStockDraft } from "../features/machines/stockDraft";
import { LanguageProvider } from "../i18n/LanguageContext";
import type { SlotRow } from "../lib/supabase";

const mocks = vi.hoisted(() => ({ saveStockUpdate: vi.fn() }));

vi.mock("../lib/supabase", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/supabase")>();
  return { ...actual, saveStockUpdate: mocks.saveStockUpdate };
});

function slot(overrides: Partial<SlotRow> = {}): SlotRow {
  return {
    id: "slot-1",
    machine_id: "machine-1",
    selection_code: "A1",
    sku_code: "SKU-ICED-COFFEE",
    product_name: "Iced Coffee",
    category: "coffee_tea",
    capacity: 10,
    current_stock: 5,
    wholesale_cost_rm: 2.1,
    retail_price_rm: 4.5,
    empty_earlier_flag: false,
    ...overrides,
  };
}

function renderGrid(slots: SlotRow[]) {
  return render(
    <LanguageProvider>
      <SlotGrid ownerId="owner-1" machineId="machine-1" slots={slots} />
    </LanguageProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("Keep unsaved stock counts on the phone", () => {
  it("brings back counts after the grid closes (tab switch, refresh) and clears them once saved", async () => {
    const user = userEvent.setup();
    const first = renderGrid([slot()]);
    const remove = screen.getByRole("button", { name: "Remove one Iced Coffee" });
    await user.click(remove);
    await user.click(remove);
    first.unmount();

    renderGrid([slot()]);
    expect(
      screen.getByText("We kept the counts you had not saved yet. Check them, then tap Save."),
    ).toBeInTheDocument();
    expect(screen.getByText("1 slot(s) changed")).toBeInTheDocument();

    mocks.saveStockUpdate.mockResolvedValue("2026-12-05T02:00:00.000Z");
    await user.click(screen.getByRole("button", { name: "Save stock update" }));
    await waitFor(() =>
      expect(mocks.saveStockUpdate).toHaveBeenCalledWith("owner-1", "machine-1", [
        { slot: slot(), newStock: 3, emptyEarlier: false },
      ]),
    );
    expect(await screen.findByText("Stock saved.")).toBeInTheDocument();
    expect(window.localStorage.getItem("vendraloop:stock-draft:machine-1")).toBeNull();
  });

  it("drops a kept count when that slot was saved with newer numbers since", async () => {
    const user = userEvent.setup();
    const first = renderGrid([slot()]);
    await user.click(screen.getByRole("button", { name: "Remove one Iced Coffee" }));
    first.unmount();

    // Someone else saved 8 in the meantime: the old draft (typed against 5) must not come back.
    renderGrid([slot({ current_stock: 8 })]);
    expect(screen.queryByText(/We kept the counts/)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save stock update" })).toBeDisabled();
  });

  it("ignores broken stored data and keeps a count within the slot capacity", () => {
    window.localStorage.setItem("vendraloop:stock-draft:machine-1", "not json");
    expect(loadStockDraft("machine-1", [slot()])).toBeNull();

    window.localStorage.setItem(
      "vendraloop:stock-draft:machine-1",
      JSON.stringify([
        { slotId: "slot-1", stock: 99, emptyEarlier: false, savedStock: 5, savedEmptyEarlier: false },
        { slotId: "gone", stock: 1, emptyEarlier: false, savedStock: 2, savedEmptyEarlier: false },
      ]),
    );
    expect(loadStockDraft("machine-1", [slot()])).toEqual({
      "slot-1": { stock: 10, emptyEarlier: false },
    });
  });
});
