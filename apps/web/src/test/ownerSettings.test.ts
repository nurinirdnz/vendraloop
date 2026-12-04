import { beforeEach, describe, expect, it, vi } from "vitest";

const supabase = vi.hoisted(() => {
  const maybeSingle = vi.fn();
  const eq = vi.fn(() => ({ maybeSingle }));
  const select = vi.fn(() => ({ eq }));
  const upsert = vi.fn();
  const from = vi.fn(() => ({ select, upsert }));
  return { client: { from } as { from: typeof from } | null, from, select, eq, maybeSingle, upsert };
});

vi.mock("../lib/supabase", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/supabase")>();
  return { ...actual, getSupabaseClient: () => supabase.client };
});

import {
  loadRepairContact,
  loadRestockBudget,
  saveRepairContact,
  saveRestockBudget,
} from "../lib/ownerSettings";

describe("owner_settings budget (#3)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    supabase.client = { from: supabase.from };
  });

  it("reads the owner's budget, turning a NUMERIC string into ringgit", async () => {
    supabase.maybeSingle.mockResolvedValue({ data: { restock_budget_rm: "120.50" }, error: null });
    await expect(loadRestockBudget("owner-1")).resolves.toBe(120.5);
    expect(supabase.from).toHaveBeenCalledWith("owner_settings");
    expect(supabase.eq).toHaveBeenCalledWith("owner_id", "owner-1");
  });

  it("returns null when the owner has no row or no budget yet", async () => {
    supabase.maybeSingle.mockResolvedValue({ data: null, error: null });
    await expect(loadRestockBudget("owner-1")).resolves.toBeNull();
    supabase.maybeSingle.mockResolvedValue({ data: { restock_budget_rm: null }, error: null });
    await expect(loadRestockBudget("owner-1")).resolves.toBeNull();
  });

  it("creates or updates the owner's row, and can clear the budget", async () => {
    supabase.upsert.mockResolvedValue({ error: null });
    await saveRestockBudget("owner-1", 80);
    expect(supabase.upsert).toHaveBeenCalledWith(
      { owner_id: "owner-1", restock_budget_rm: 80 },
      { onConflict: "owner_id" },
    );
    await saveRestockBudget("owner-1", null);
    expect(supabase.upsert).toHaveBeenLastCalledWith(
      { owner_id: "owner-1", restock_budget_rm: null },
      { onConflict: "owner_id" },
    );
  });

  it("throws when the database refuses, so the page can say it is saved on this phone only", async () => {
    supabase.upsert.mockResolvedValue({ error: { message: "violates check constraint" } });
    await expect(saveRestockBudget("owner-1", 80)).rejects.toThrow("violates check constraint");
    supabase.maybeSingle.mockResolvedValue({ data: null, error: { message: "permission denied" } });
    await expect(loadRestockBudget("owner-1")).rejects.toThrow("permission denied");
  });

  it("throws when Supabase is not set up", async () => {
    supabase.client = null;
    await expect(loadRestockBudget("owner-1")).rejects.toThrow("Supabase is not configured.");
    await expect(saveRestockBudget("owner-1", 1)).rejects.toThrow("Supabase is not configured.");
  });
});

describe("owner_settings repair person (#2)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    supabase.client = { from: supabase.from };
  });

  it("reads the saved repair person, or null when name or phone is missing", async () => {
    supabase.maybeSingle.mockResolvedValue({
      data: { repair_contact_name: "Ah Seng", repair_contact_phone: "60123456789" },
      error: null,
    });
    await expect(loadRepairContact("owner-1")).resolves.toEqual({
      name: "Ah Seng",
      phone: "60123456789",
    });
    expect(supabase.select).toHaveBeenLastCalledWith("repair_contact_name, repair_contact_phone");

    supabase.maybeSingle.mockResolvedValue({
      data: { repair_contact_name: "Ah Seng", repair_contact_phone: null },
      error: null,
    });
    await expect(loadRepairContact("owner-1")).resolves.toBeNull();
    supabase.maybeSingle.mockResolvedValue({ data: null, error: null });
    await expect(loadRepairContact("owner-1")).resolves.toBeNull();
  });

  it("saves only the repair columns, so the Restock budget is left alone", async () => {
    supabase.upsert.mockResolvedValue({ error: null });
    await saveRepairContact("owner-1", { name: "Ah Seng", phone: "60123456789" });
    expect(supabase.upsert).toHaveBeenCalledWith(
      { owner_id: "owner-1", repair_contact_name: "Ah Seng", repair_contact_phone: "60123456789" },
      { onConflict: "owner_id" },
    );
  });

  it("throws when the database refuses the repair person", async () => {
    supabase.upsert.mockResolvedValue({ error: { message: "violates check constraint" } });
    await expect(
      saveRepairContact("owner-1", { name: "Ah Seng", phone: "60123456789" }),
    ).rejects.toThrow("violates check constraint");
  });
});
