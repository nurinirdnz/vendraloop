import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SlotRow } from "./supabase";

interface Call {
  table: string;
  op: "insert" | "update" | "delete";
  payload?: unknown;
  target?: unknown;
}

const fake = vi.hoisted(() => ({
  calls: [] as Call[],
  failWhen: null as ((call: Call) => boolean) | null,
  rpcCalls: [] as { name: string; args: unknown }[],
  // Default: the database function is not installed yet, so the step-by-step save runs.
  rpcResult: { data: null, error: { code: "PGRST202", message: "function not found" } } as {
    data: unknown;
    error: { code?: string; message: string } | null;
  },
}));

// A tiny stand-in for the Supabase query builder that records every write.
vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({
    // Only here so the one-day sign-out check can subscribe; no auth events are sent.
    auth: { onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => undefined } } }) },
    rpc: (name: string, args: unknown) => {
      fake.rpcCalls.push({ name, args });
      return Promise.resolve(fake.rpcResult);
    },
    from: (table: string) => ({
      insert: (payload: unknown[]) => {
        const call: Call = { table, op: "insert", payload };
        fake.calls.push(call);
        const failed = fake.failWhen?.(call) ?? false;
        const result = failed
          ? { data: null, error: { message: "network error" } }
          : { data: payload.map((_, index) => ({ id: `${table}-${index}` })), error: null };
        return { select: () => ({ returns: () => Promise.resolve(result) }) };
      },
      update: (payload: unknown) => ({
        eq: (_column: string, value: unknown) => {
          const call: Call = { table, op: "update", payload, target: value };
          fake.calls.push(call);
          const failed = fake.failWhen?.(call) ?? false;
          return Promise.resolve({ error: failed ? { message: "network error" } : null });
        },
      }),
      delete: () => ({
        in: (_column: string, ids: unknown) => {
          fake.calls.push({ table, op: "delete", target: ids });
          return Promise.resolve({ error: null });
        },
      }),
    }),
  }),
}));

vi.mock("./env", () => ({
  getFrontendEnv: () => ({
    apiBaseUrl: "http://localhost:8000",
    supabaseUrl: "https://example.supabase.co",
    supabaseAnonKey: "public-anon-key",
    isSupabaseConfigured: true,
  }),
}));

const { saveStockUpdate, StockChangedError } = await import("./supabase");

function slot(id: string, currentStock: number): SlotRow {
  return {
    id,
    machine_id: "machine-1",
    selection_code: id.toUpperCase(),
    sku_code: `SKU-${id.toUpperCase()}`,
    product_name: `Product ${id}`,
    category: "chilled_beverage",
    capacity: 10,
    current_stock: currentStock,
    wholesale_cost_rm: 2,
    retail_price_rm: 4.5,
    empty_earlier_flag: false,
  };
}

beforeEach(() => {
  fake.calls.length = 0;
  fake.failWhen = null;
  fake.rpcCalls.length = 0;
  fake.rpcResult = { data: null, error: { code: "PGRST202", message: "function not found" } };
});

describe("saveStockUpdate in one database transaction", () => {
  it("sends every change to save_stock_update with the stock this phone saw, and writes nothing else", async () => {
    fake.rpcResult = { data: "2026-12-05T02:00:00+00:00", error: null };

    const checkedAt = await saveStockUpdate("owner-1", "machine-1", [
      { slot: slot("a1", 7), newStock: 4, emptyEarlier: true },
      { slot: slot("a2", 4), newStock: 10, emptyEarlier: false, countedStock: 3 },
    ]);

    expect(fake.rpcCalls).toEqual([
      {
        name: "save_stock_update",
        args: {
          p_machine_id: "machine-1",
          p_changes: [
            { slot_id: "a1", expected_stock: 7, new_stock: 4, empty_earlier: true, counted_stock: null },
            { slot_id: "a2", expected_stock: 4, new_stock: 10, empty_earlier: false, counted_stock: 3 },
          ],
        },
      },
    ]);
    expect(fake.calls).toEqual([]);
    expect(checkedAt).toBe("2026-12-05T02:00:00.000Z");
  });

  it("explains when another phone changed the stock first", async () => {
    fake.rpcResult = { data: null, error: { code: "P0001", message: "STOCK_CHANGED" } };

    await expect(
      saveStockUpdate("owner-1", "machine-1", [{ slot: slot("a1", 7), newStock: 4, emptyEarlier: false }]),
    ).rejects.toBeInstanceOf(StockChangedError);
    expect(fake.calls).toEqual([]);
  });

  it("reports other database errors without falling back to the step-by-step save", async () => {
    fake.rpcResult = { data: null, error: { code: "08006", message: "network error" } };

    await expect(
      saveStockUpdate("owner-1", "machine-1", [{ slot: slot("a1", 7), newStock: 4, emptyEarlier: false }]),
    ).rejects.toThrow("network error");
    expect(fake.calls).toEqual([]);
  });
});

describe("saveStockUpdate step by step, before the database function is installed (VEN-20)", () => {
  it("records the sale and refill first, then updates the slot counts and the check time", async () => {
    const checkedAt = await saveStockUpdate("owner-1", "machine-1", [
      { slot: slot("a1", 7), newStock: 4, emptyEarlier: true },
      { slot: slot("a2", 2), newStock: 10, emptyEarlier: false },
    ]);

    expect(fake.calls.map((call) => `${call.op}:${call.table}`)).toEqual([
      "insert:sales_logs",
      "insert:restock_logs",
      "update:slots",
      "update:slots",
      "update:machines",
    ]);
    expect(fake.calls[4]).toEqual({
      table: "machines",
      op: "update",
      payload: { stock_checked_at: checkedAt },
      target: "machine-1",
    });
    expect(Number.isNaN(new Date(checkedAt).getTime())).toBe(false);
    expect(fake.calls[0].payload).toEqual([
      expect.objectContaining({ slot_id: "a1", units_sold: 3, revenue_rm: 13.5, owner_id: "owner-1" }),
    ]);
    expect(fake.calls[1].payload).toEqual([
      expect.objectContaining({ slot_id: "a2", units_added: 8, restock_cost_rm: 16 }),
    ]);
  });

  it("undoes everything if a slot update fails halfway, so counts and history stay in sync", async () => {
    fake.failWhen = (call) => call.op === "update" && call.target === "a2";

    await expect(
      saveStockUpdate("owner-1", "machine-1", [
        { slot: slot("a1", 7), newStock: 4, emptyEarlier: true },
        { slot: slot("a2", 6), newStock: 5, emptyEarlier: false },
      ]),
    ).rejects.toThrow("network error");

    // 1 sales insert (both rows), a1 update, a2 update (fails) → undo starts after these 3.
    const undo = fake.calls.slice(3);
    expect(undo).toEqual([
      // a1 was already updated → put back to its old count and flag.
      {
        table: "slots",
        op: "update",
        payload: { current_stock: 7, empty_earlier_flag: false },
        target: "a1",
      },
      // Both new sales rows are removed.
      { table: "sales_logs", op: "delete", target: ["sales_logs-0", "sales_logs-1"] },
    ]);
  });

  it("with no changes, only saves the check time (the owner confirmed the stock is the same)", async () => {
    const checkedAt = await saveStockUpdate("owner-1", "machine-1", []);
    expect(fake.calls).toEqual([
      {
        table: "machines",
        op: "update",
        payload: { stock_checked_at: checkedAt },
        target: "machine-1",
      },
    ]);
  });

  it("undoes the stock counts if the check time cannot be saved", async () => {
    fake.failWhen = (call) => call.table === "machines";

    await expect(
      saveStockUpdate("owner-1", "machine-1", [
        { slot: slot("a1", 7), newStock: 4, emptyEarlier: false },
      ]),
    ).rejects.toThrow("network error");

    // sales insert, a1 update, machines update (fails), then the undo.
    expect(fake.calls.slice(3)).toEqual([
      {
        table: "slots",
        op: "update",
        payload: { current_stock: 7, empty_earlier_flag: false },
        target: "a1",
      },
      { table: "sales_logs", op: "delete", target: ["sales_logs-0"] },
    ]);
  });

  it("Complete refill records what sold and what was put in for the same slot", async () => {
    await saveStockUpdate("owner-1", "machine-1", [
      { slot: slot("a1", 7), countedStock: 4, newStock: 10, emptyEarlier: false },
    ]);

    expect(fake.calls.map((call) => `${call.op}:${call.table}`)).toEqual([
      "insert:sales_logs",
      "insert:restock_logs",
      "update:slots",
      "update:machines",
    ]);
    expect(fake.calls[0].payload).toEqual([
      expect.objectContaining({ slot_id: "a1", units_sold: 3, revenue_rm: 13.5 }),
    ]);
    expect(fake.calls[1].payload).toEqual([
      expect.objectContaining({
        slot_id: "a1",
        units_added: 6,
        stock_before: 4,
        stock_after: 10,
        restock_cost_rm: 12,
      }),
    ]);
    expect(fake.calls[2].payload).toEqual({ current_stock: 10, empty_earlier_flag: false });
  });

  it("writes nothing to slots if recording the sale fails", async () => {
    fake.failWhen = (call) => call.op === "insert" && call.table === "sales_logs";

    await expect(
      saveStockUpdate("owner-1", "machine-1", [
        { slot: slot("a1", 7), newStock: 4, emptyEarlier: false },
      ]),
    ).rejects.toThrow("network error");

    expect(fake.calls.some((call) => call.table === "slots")).toBe(false);
  });
});
