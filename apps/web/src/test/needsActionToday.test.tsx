import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { groupVisits } from "../features/decision/visitGroups";
import { NextVisitCard } from "../features/decision/NextVisitCard";
import type { MachineVisit } from "../features/decision/loadMachinePlans";
import { actionReasonsToday } from "../features/decision/nextVisit";
import { LanguageProvider } from "../i18n/LanguageContext";
import type { HealthIssueRow, MachineWithSlots, SlotRow } from "../lib/supabase";
import { MachinesPage } from "../pages/MachinesPage";
import type { MachineDecisionSignal, SlotDecision } from "../types/api";

const mocks = vi.hoisted(() => ({
  loadMachinePlans: vi.fn(),
  listOwnerMachines: vi.fn(),
}));

vi.mock("../features/auth/useAuth", () => ({
  useAuth: () => ({
    isConfigured: true,
    isLoading: false,
    session: null,
    user: { id: "owner-1" },
  }),
}));

vi.mock("../features/decision/loadMachinePlans", () => ({
  loadMachinePlans: mocks.loadMachinePlans,
}));

vi.mock("../lib/supabase", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/supabase")>();
  return { ...actual, listOwnerMachines: mocks.listOwnerMachines };
});

// The stock grid and problem buttons are tested elsewhere; keep this test on navigation.
vi.mock("../features/machines/SlotGrid", () => ({ SlotGrid: () => null }));
vi.mock("../features/machines/QuickHealthReport", () => ({ QuickHealthReport: () => null }));
// Stand-in for the Add item form: one button that "saves" a new slot straight away.
vi.mock("../features/machines/AddSlotForm", () => ({
  AddSlotForm: ({ machineId, onAdded }: { machineId: string; onAdded: (slot: SlotRow) => void }) => (
    <button
      type="button"
      onClick={() =>
        onAdded({
          id: `new-${machineId}`,
          machine_id: machineId,
          selection_code: "A9",
          sku_code: "NEW",
          product_name: "New item",
          category: "chilled_beverage",
          capacity: 10,
          current_stock: 5,
          wholesale_cost_rm: 1,
          retail_price_rm: 2,
          empty_earlier_flag: false,
        })
      }
    >
      {`Test add item ${machineId}`}
    </button>
  ),
}));

/** Fixed "now": 4 Dec 2026, 9am local time. */
const NOW = new Date(2026, 11, 4, 9, 0);

function decision(overrides: Partial<SlotDecision>): SlotDecision {
  return {
    sku_code: "SKU-A",
    product_name: "Product A",
    category: "chilled_beverage",
    current_stock: 5,
    capacity: 10,
    pred_daily_p50: 1,
    pred_daily_p80: 2,
    pred_daily_p90: 3,
    target_service_alpha: 0.8,
    target_horizon_demand: 4,
    stockout_probability: 0.1,
    expected_stockout_regret_rm: 0,
    recommended_restock_qty: 0,
    days_to_stockout: 5,
    censoring_adjusted: false,
    slot_inference_mode: "cold_start_prior",
    ...overrides,
  };
}

function plan(visitDate: string, decisions: SlotDecision[]): MachineDecisionSignal {
  return {
    machine_id: "m",
    machine_name: "m",
    model_version: "test",
    inference_mode: "cold_start_prior",
    artefacts_loaded: true,
    horizon_days: 2,
    next_best_visit_date: visitDate,
    visit_urgency: "low",
    total_stockout_regret_rm: 0,
    total_recommended_units: 0,
    estimated_restock_cost_rm: 0,
    estimated_gross_profit_rm: 0,
    slot_decisions: decisions,
    prediction_log_id: "log",
    inference_latency_ms: 1,
    notice: "",
  };
}

function machine(id: string, name: string): MachineWithSlots {
  return {
    id,
    machine_code: `VM-${id}`,
    name,
    location_name: "Shah Alam",
    district: "Shah Alam",
    status: "active",
    created_at: new Date(2026, 11, 1).toISOString(),
    stock_checked_at: new Date().toISOString(),
    slots: [],
  };
}

function issue(machineId: string, type: HealthIssueRow["issue_type"]): HealthIssueRow {
  return {
    id: `issue-${type}`,
    machine_id: machineId,
    issue_type: type,
    severity: "warning",
    status: "open",
    description: "",
    reported_at: NOW.toISOString(),
  };
}

describe("actionReasonsToday (VEN-39 Home summary)", () => {
  it("lists empty slots, almost-empty slots and problems, most serious first", () => {
    const reasons = actionReasonsToday(
      plan("2026-12-06", [
        decision({ current_stock: 0, recommended_restock_qty: 10, days_to_stockout: 0 }),
        decision({ current_stock: 0, recommended_restock_qty: 10, days_to_stockout: 0 }),
        decision({ current_stock: 2, recommended_restock_qty: 6, days_to_stockout: 0.8 }),
        decision({ current_stock: 8, recommended_restock_qty: 0, days_to_stockout: 6 }),
      ]),
      ["cooling", "cooling"],
      NOW,
    );
    expect(reasons).toEqual([
      { kind: "empty", count: 2 },
      { kind: "almostEmpty", count: 1 },
      { kind: "problem", issueTypes: ["cooling"] },
    ]);
  });

  it("does not count a slot as almost empty when no restock is suggested", () => {
    const reasons = actionReasonsToday(
      plan("2026-12-06", [decision({ current_stock: 1, recommended_restock_qty: 0, days_to_stockout: 0.5 })]),
      [],
      NOW,
    );
    expect(reasons).toEqual([]);
  });

  it("says restock is due when the visit date is today or past and nothing else applies", () => {
    expect(actionReasonsToday(plan("2026-12-04", [decision({})]), [], NOW)).toEqual([
      { kind: "restockDue" },
    ]);
    expect(actionReasonsToday(plan("2026-12-02", [decision({})]), [], NOW)).toEqual([
      { kind: "restockDue" },
    ]);
    expect(actionReasonsToday(plan("2026-12-05", [decision({})]), [], NOW)).toEqual([]);
  });
});

describe("Home 'Needs action today' (VEN-39)", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"], now: NOW });
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  function renderCard() {
    return render(
      <LanguageProvider>
        <MemoryRouter>
          <NextVisitCard />
        </MemoryRouter>
      </LanguageProvider>,
    );
  }

  it("shows only machines that need the owner today, with plain reasons and a link to open each one", async () => {
    const visits: MachineVisit[] = [
      {
        machine: machine("m1", "UiTM Library"),
        plan: plan("2026-12-04", [
          decision({ current_stock: 0, recommended_restock_qty: 10, days_to_stockout: 0 }),
        ]),
        issues: [issue("m1", "cooling")],
      },
      {
        machine: machine("m2", "Section 7 Shop"),
        plan: plan("2026-12-08", [decision({})]),
        issues: [],
      },
    ];
    mocks.loadMachinePlans.mockResolvedValue({ visits, failedMachines: [] });

    renderCard();

    const summary = await screen.findByRole("region", { name: "Needs action today" });
    const links = within(summary).getAllByRole("link");
    expect(links).toHaveLength(1);
    expect(links[0]).toHaveAttribute("href", "/machines#machine-m1");
    expect(links[0]).toHaveAccessibleName("Open UiTM Library: Empty slots: 1, Problem: Warm fridge");
    expect(within(summary).getByText("Empty slots: 1 · Problem: Warm fridge")).toBeInTheDocument();
    expect(within(summary).queryByText("Section 7 Shop")).not.toBeInTheDocument();
  });

  it("says nothing needs action when every machine is fine today", async () => {
    mocks.loadMachinePlans.mockResolvedValue({
      visits: [
        { machine: machine("m2", "Section 7 Shop"), plan: plan("2026-12-08", [decision({})]), issues: [] },
      ],
      failedMachines: [],
    });

    renderCard();

    const summary = await screen.findByRole("region", { name: "Needs action today" });
    expect(within(summary).getByText("Nothing needs action today.")).toBeInTheDocument();
    expect(within(summary).queryByRole("link")).not.toBeInTheDocument();
  });
});

describe("Home groups: busy machines first", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"], now: NOW });
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  const visits = (): MachineVisit[] => [
    { machine: machine("m1", "UiTM Library"), plan: plan("2026-12-04", [decision({ current_stock: 0, recommended_restock_qty: 10, days_to_stockout: 0 })]), issues: [] },
    { machine: machine("m2", "Section 7 Shop"), plan: plan("2026-12-06", [decision({})]), issues: [] },
    { machine: machine("m3", "AEON Mall"), plan: plan("2026-12-20", [decision({})]), issues: [] },
  ];

  it("sorts machines into today, the next 3 days and all good", () => {
    const groups = groupVisits(visits(), NOW, "2026-12-07");
    expect(groups.today.map(({ visit }) => visit.machine.id)).toEqual(["m1"]);
    expect(groups.soon.map((visit) => visit.machine.id)).toEqual(["m2"]);
    expect(groups.fine.map((visit) => visit.machine.id)).toEqual(["m3"]);
  });

  it("shows counts, today's plan in full, the next 3 days as short rows and the rest closed", async () => {
    mocks.loadMachinePlans.mockResolvedValue({ visits: visits(), failedMachines: [] });
    render(
      <LanguageProvider>
        <MemoryRouter>
          <NextVisitCard />
        </MemoryRouter>
      </LanguageProvider>,
    );

    expect(await screen.findByText("Today: 1")).toBeInTheDocument();
    expect(screen.getByText("Next 3 days: 1")).toBeInTheDocument();
    expect(screen.getByText("All good: 1")).toBeInTheDocument();
    const today = screen.getByRole("region", { name: "Needs action today" });
    expect(within(today).getByText("UiTM Library")).toBeInTheDocument();
    const soon = screen.getByRole("region", { name: "Visit in the next 3 days" });
    expect(within(soon).getByText("Section 7 Shop").closest("details")?.open).toBe(false);
    const fine = screen.getByText("All good for now (1)").closest("details") as HTMLDetailsElement;
    expect(fine.open).toBe(false);
    expect(within(fine).getByText("AEON Mall")).toBeInTheDocument();
  });
});

describe("Machines page opened from Home (VEN-39)", () => {
  it("moves focus to the machine named in the link", async () => {
    mocks.listOwnerMachines.mockResolvedValue([
      machine("m1", "UiTM Library"),
      machine("m2", "Section 7 Shop"),
    ]);

    render(
      <LanguageProvider>
        <MemoryRouter initialEntries={["/machines#machine-m2"]}>
          <MachinesPage />
        </MemoryRouter>
      </LanguageProvider>,
    );

    await screen.findByRole("heading", { name: "Section 7 Shop" });
    const target = document.getElementById("machine-m2");
    expect(target).toBeVisible();
    expect(target).not.toBeNull();
    expect(document.activeElement).toBe(target);
  });

  it("does not jump back to that machine after the owner adds an item elsewhere", async () => {
    mocks.listOwnerMachines.mockResolvedValue([
      machine("m1", "UiTM Library"),
      machine("m2", "Section 7 Shop"),
    ]);

    render(
      <LanguageProvider>
        <MemoryRouter initialEntries={["/machines#machine-m2"]}>
          <MachinesPage />
        </MemoryRouter>
      </LanguageProvider>,
    );

    await screen.findByRole("heading", { name: "Section 7 Shop" });
    expect(document.activeElement).toBe(document.getElementById("machine-m2"));

    // The linked machine is open; the owner then opens the first machine from its tile.
    fireEvent.click(screen.getByRole("button", { name: /^UiTM Library/ }));
    await screen.findByRole("heading", { name: "UiTM Library" });
    // Opening a tile moves focus to that machine's card on the next frame.
    await waitFor(() => expect(document.activeElement).toBe(document.getElementById("machine-m1")));

    const addOnFirst = screen.getByRole("button", { name: "Test add item m1" });
    addOnFirst.focus();
    fireEvent.click(addOnFirst);

    expect(await screen.findByRole("button", { name: "Test add item m1" })).toBe(addOnFirst);
    expect(document.activeElement).toBe(addOnFirst);
  });
});
