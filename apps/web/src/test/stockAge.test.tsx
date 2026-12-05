import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { actionReasonsToday } from "../features/decision/nextVisit";
import { MachineList } from "../features/machines/MachineList";
import { StaleStockNotice } from "../features/machines/StaleStockNotice";
import {
  describeStockChecked,
  findStaleMachines,
  getStockAge,
  STOCK_STALE_AFTER_DAYS,
} from "../features/machines/stockAge";
import { en } from "../i18n/en";
import { LanguageProvider } from "../i18n/LanguageContext";
import { ms } from "../i18n/ms";
import type { MachineWithSlots } from "../lib/supabase";

const db = vi.hoisted(() => ({
  saveStockUpdate: vi.fn<() => Promise<string>>(),
  listOpenHealthIssues: vi.fn(),
  reportHealthIssue: vi.fn(),
  resolveHealthIssue: vi.fn(),
}));

vi.mock("../lib/supabase", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/supabase")>();
  return { ...actual, ...db };
});

/** Friday 5 Dec 2026, 10:00 am local time. */
const NOW = new Date(2026, 11, 5, 10, 0);

function daysBefore(days: number, hour = 9): string {
  return new Date(2026, 11, 5 - days, hour, 0).toISOString();
}

function machine(checkedAt: string): MachineWithSlots {
  return {
    id: "m1",
    machine_code: "VM-01",
    name: "UiTM Library",
    location_name: "UiTM Shah Alam",
    district: "Shah Alam",
    status: "active",
    created_at: daysBefore(10),
    stock_checked_at: checkedAt,
    slots: [
      {
        id: "s1",
        machine_id: "m1",
        selection_code: "A1",
        sku_code: "SKU-MILO",
        product_name: "Milo",
        category: "chilled_beverage",
        capacity: 10,
        current_stock: 6,
        wholesale_cost_rm: 1.5,
        retail_price_rm: 3,
        empty_earlier_flag: false,
      },
    ],
  };
}

function renderMachine(checkedAt: string, language: "en" | "ms" = "en") {
  return render(
    <LanguageProvider initialLanguage={language}>
      <MachineList
        ownerId="owner-1"
        machines={[machine(checkedAt)]}
        onSlotsChanged={() => undefined}
        onSlotRemoved={() => undefined}
        onMachineRemoved={() => undefined}
      />
    </LanguageProvider>,
  );
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  db.saveStockUpdate.mockReset().mockResolvedValue(NOW.toISOString());
  db.listOpenHealthIssues.mockReset().mockResolvedValue([]);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("getStockAge", () => {
  it("counts calendar days and marks old counts", () => {
    expect(getStockAge(daysBefore(0), NOW)).toEqual({ daysAgo: 0, isStale: false });
    // 11 pm last night is still "yesterday", even though it is under 24 hours ago.
    expect(getStockAge(daysBefore(1, 23), NOW)).toEqual({ daysAgo: 1, isStale: false });
    expect(getStockAge(daysBefore(STOCK_STALE_AFTER_DAYS - 1), NOW)?.isStale).toBe(false);
    expect(getStockAge(daysBefore(STOCK_STALE_AFTER_DAYS), NOW)).toEqual({
      daysAgo: STOCK_STALE_AFTER_DAYS,
      isStale: true,
    });
  });

  it("never goes below 0 and returns null when the time cannot be read", () => {
    expect(getStockAge(new Date(2026, 11, 6).toISOString(), NOW)).toEqual({
      daysAgo: 0,
      isStale: false,
    });
    expect(getStockAge("not a date", NOW)).toBeNull();
    expect(getStockAge(null, NOW)).toBeNull();
    expect(getStockAge("", NOW)).toBeNull();
  });
});

describe("describeStockChecked", () => {
  it("says today, yesterday or how many days ago, in both languages", () => {
    expect(describeStockChecked(daysBefore(0), en.stockAge, "en-MY", NOW)).toMatch(
      /^Stock checked today, 9:00/,
    );
    expect(describeStockChecked(daysBefore(1), en.stockAge, "en-MY", NOW)).toMatch(
      /^Stock checked yesterday, 9:00/,
    );
    expect(describeStockChecked(daysBefore(4), en.stockAge, "en-MY", NOW)).toBe(
      "Stock checked 4 days ago",
    );
    expect(describeStockChecked(daysBefore(4), ms.stockAge, "ms-MY", NOW)).toBe(
      "Stok disemak 4 hari lalu",
    );
    expect(describeStockChecked("bad", en.stockAge, "en-MY", NOW)).toBe(
      "Stock check time not available",
    );
  });
});

describe("findStaleMachines", () => {
  it("lists only machines with old counts, oldest first", () => {
    const stale = findStaleMachines(
      [
        { id: "a", name: "Fresh", stock_checked_at: daysBefore(1) },
        { id: "b", name: "Old", stock_checked_at: daysBefore(3) },
        { id: "c", name: "Oldest", stock_checked_at: daysBefore(9) },
        { id: "d", name: "Unknown", stock_checked_at: "bad" },
      ],
      NOW,
    );
    expect(stale).toEqual([
      { id: "c", name: "Oldest", daysAgo: 9 },
      { id: "b", name: "Old", daysAgo: 3 },
    ]);
  });
});

describe("Needs action today: old stock numbers", () => {
  const plan = {
    next_best_visit_date: "2026-12-05",
    slot_decisions: [],
  };

  it("adds the old-stock reason last and keeps the restock reason", () => {
    expect(actionReasonsToday(plan, ["cooling"], NOW, daysBefore(4))).toEqual([
      { kind: "problem", issueTypes: ["cooling"] },
      { kind: "staleStock", days: 4 },
    ]);
    expect(actionReasonsToday(plan, [], NOW, daysBefore(4))).toEqual([
      { kind: "restockDue" },
      { kind: "staleStock", days: 4 },
    ]);
  });

  it("adds nothing when the stock is recent or the time is unknown", () => {
    expect(actionReasonsToday({ ...plan, next_best_visit_date: "2026-12-08" }, [], NOW, daysBefore(1))).toEqual([]);
    expect(actionReasonsToday({ ...plan, next_best_visit_date: "2026-12-08" }, [], NOW, null)).toEqual([]);
  });
});

describe("Machine card: when the stock was checked (#8)", () => {
  it("shows a calm line when the stock is recent", async () => {
    renderMachine(daysBefore(0));
    expect(await screen.findByText(/^Stock checked today, 9:00/)).toBeInTheDocument();
    expect(screen.queryByText(en.stockAge.staleWarning)).not.toBeInTheDocument();
  });

  it("warns when the stock is old, and clears it after the owner confirms nothing changed", async () => {
    renderMachine(daysBefore(4));
    expect(await screen.findByText("Stock checked 4 days ago.")).toBeInTheDocument();
    expect(screen.getByText(en.stockAge.staleWarning)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save stock update" })).toBeDisabled();

    fireEvent.click(screen.getByRole("button", { name: "Stock is still the same" }));

    expect(await screen.findByText("Thanks. Stock marked as checked.")).toBeInTheDocument();
    expect(db.saveStockUpdate).toHaveBeenCalledWith("owner-1", "m1", []);
    expect(screen.queryByText(en.stockAge.staleWarning)).not.toBeInTheDocument();
    expect(screen.getByText(/^Stock checked today, 10:00/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Stock is still the same" })).not.toBeInTheDocument();
  });

  it("updates the time after a normal stock save too", async () => {
    renderMachine(daysBefore(5));
    fireEvent.click(await screen.findByRole("button", { name: "Remove one Milo" }));
    expect(screen.queryByRole("button", { name: "Stock is still the same" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Save stock update" }));

    expect(await screen.findByText("Stock saved.")).toBeInTheDocument();
    expect(screen.getByText(/^Stock checked today, 10:00/)).toBeInTheDocument();
  });

  it("keeps the warning and says so when confirming fails", async () => {
    db.saveStockUpdate.mockRejectedValue(new Error("offline"));
    renderMachine(daysBefore(4));
    fireEvent.click(await screen.findByRole("button", { name: "Stock is still the same" }));

    expect(await screen.findByText(en.grid.saveError)).toBeInTheDocument();
    expect(screen.getByText(en.stockAge.staleWarning)).toBeInTheDocument();
  });

  it("shows the warning in Bahasa Melayu", async () => {
    renderMachine(daysBefore(4), "ms");
    expect(await screen.findByText("Stok disemak 4 hari lalu.")).toBeInTheDocument();
    expect(screen.getByText(ms.stockAge.staleWarning)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Stok masih sama" })).toBeInTheDocument();
  });
});

describe("Restock page notice", () => {
  it("links each machine with old stock to its card, and shows nothing otherwise", () => {
    const { container, rerender } = render(
      <MemoryRouter>
        <LanguageProvider>
          <StaleStockNotice machines={[{ id: "m1", name: "UiTM Library", daysAgo: 4 }]} />
        </LanguageProvider>
      </MemoryRouter>,
    );
    expect(screen.getByRole("heading", { name: "Some stock numbers are old" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "UiTM Library: checked 4 days ago" })).toHaveAttribute(
      "href",
      "/machines#machine-m1",
    );

    rerender(
      <MemoryRouter>
        <LanguageProvider>
          <StaleStockNotice machines={[]} />
        </LanguageProvider>
      </MemoryRouter>,
    );
    expect(container).toBeEmptyDOMElement();
  });
});
