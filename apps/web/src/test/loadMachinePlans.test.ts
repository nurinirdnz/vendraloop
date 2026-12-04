import { beforeEach, describe, expect, it, vi } from "vitest";

import { loadMachinePlans } from "../features/decision/loadMachinePlans";
import type { MachineWithSlots } from "../lib/supabase";

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  listOwnerMachines: vi.fn(),
  listRecentSales: vi.fn(),
  listOpenHealthIssues: vi.fn(),
  fetchDecisionRecommendation: vi.fn(),
}));

vi.mock("../lib/supabase", () => ({
  getSupabaseClient: () => ({ auth: { getSession: mocks.getSession } }),
  listOwnerMachines: mocks.listOwnerMachines,
  listRecentSales: mocks.listRecentSales,
  listOpenHealthIssues: mocks.listOpenHealthIssues,
}));

vi.mock("../lib/api", () => ({
  fetchDecisionRecommendation: mocks.fetchDecisionRecommendation,
}));

const machine = {
  id: "machine-1",
  name: "UiTM Library",
  slots: [
    {
      id: "slot-1",
      selection_code: "A1",
      product_name: "Coke 320ml",
      capacity: 10,
      current_stock: 2,
      wholesale_cost_rm: 1.2,
      retail_price_rm: 2.5,
    },
  ],
} as unknown as MachineWithSlots;

describe("loadMachinePlans (VEN-39 owner proof)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.listOwnerMachines.mockResolvedValue([machine]);
    mocks.listRecentSales.mockResolvedValue([]);
    mocks.listOpenHealthIssues.mockResolvedValue([]);
    mocks.fetchDecisionRecommendation.mockResolvedValue({ next_best_visit_date: "2026-12-05" });
  });

  it("sends the signed-in owner's token so the server can prove who owns the log", async () => {
    mocks.getSession.mockResolvedValue({ data: { session: { access_token: "owner-token" } } });

    await loadMachinePlans("owner-1");

    expect(mocks.fetchDecisionRecommendation).toHaveBeenCalledTimes(1);
    expect(mocks.fetchDecisionRecommendation.mock.calls[0][2]).toBe("owner-token");
  });

  it("still loads the plan with no token when reading the session fails", async () => {
    mocks.getSession.mockRejectedValue(new Error("storage blocked"));

    const visits = await loadMachinePlans("owner-1");

    expect(visits).toHaveLength(1);
    expect(mocks.fetchDecisionRecommendation.mock.calls[0][2]).toBeUndefined();
  });
});
