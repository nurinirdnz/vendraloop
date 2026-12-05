import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { clearAllStockDrafts } from "../features/machines/stockDraft";
import { getFrontendEnv } from "./env";

let cachedClient: SupabaseClient | null = null;

/** Longest time (ms) an owner stays signed in after typing their password: 1 day. */
export const MAX_SIGNED_IN_MS = 24 * 60 * 60 * 1000;

/** Supabase access-token claims used here. `amr` lists how this device signed in. */
interface AccessTokenClaims {
  amr?: Array<{ method?: unknown; timestamp?: unknown }>;
}

/** Milliseconds in one second (`amr` timestamps are in seconds). */
const MS_PER_SECOND = 1000;

/**
 * When the owner last typed their password on THIS device, in ms since 1970,
 * read from the access token's `amr` claim (method "password", timestamp in
 * seconds). Unlike `user.last_sign_in_at`, which belongs to the whole account
 * and moves when the owner signs in on another device, this stays the same
 * when the token refreshes. Returns null if the token or claim is missing or broken.
 */
export function passwordSignInMs(accessToken: string | undefined): number | null {
  const payload = accessToken?.split(".")[1];
  if (!payload) {
    return null;
  }
  let claims: AccessTokenClaims;
  try {
    const base64 = payload.replace(/-/g, "+").replace(/_/g, "/");
    claims = JSON.parse(atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, "="))) as AccessTokenClaims;
  } catch {
    return null;
  }
  if (!Array.isArray(claims.amr)) {
    return null;
  }
  const times = claims.amr
    .filter((entry) => entry?.method === "password" && typeof entry.timestamp === "number")
    .map((entry) => (entry.timestamp as number) * MS_PER_SECOND)
    .filter((ms) => Number.isFinite(ms));
  return times.length > 0 ? Math.max(...times) : null;
}

/**
 * True when the owner typed their password on this device more than
 * `MAX_SIGNED_IN_MS` ago (see `passwordSignInMs`). A missing or broken time
 * returns false, so a bad token never locks an owner out.
 */
export function isSignInTooOld(session: { access_token: string }, nowMs: number): boolean {
  const signedInMs = passwordSignInMs(session.access_token);
  if (signedInMs === null) {
    return false;
  }
  return nowMs - signedInMs > MAX_SIGNED_IN_MS;
}

/**
 * Signs the owner out on this device once their sign-in is older than one day.
 * Checked when the saved session loads and on every token refresh (about once
 * an hour while the app is open), so an open tab is also covered.
 * `scope: "local"` keeps the owner's other phones and laptops signed in.
 */
function enforceSignInLimit(client: SupabaseClient): void {
  client.auth.onAuthStateChange((_event, session) => {
    if (!session || !isSignInTooOld(session, Date.now())) {
      return;
    }
    // Supabase warns against awaiting auth calls inside this callback; run it next tick.
    setTimeout(() => {
      void client.auth.signOut({ scope: "local" });
    }, 0);
  });
}

/**
 * Clears unsaved stock counts kept on this phone whenever the owner is signed
 * out: the Sign out button, "Leave demo", the one-day limit above, or an
 * expired session. Listening to the event covers every path in one place, and
 * only after the sign-out really happened (a failed sign-out keeps the counts).
 */
function clearDraftsOnSignOut(client: SupabaseClient): void {
  client.auth.onAuthStateChange((event) => {
    if (event === "SIGNED_OUT") {
      clearAllStockDrafts();
    }
  });
}

/**
 * Returns the browser Supabase client when public keys are configured, or null
 * during unconfigured local previews so the app starts cleanly without secrets.
 */
export function getSupabaseClient(): SupabaseClient | null {
  const env = getFrontendEnv();
  if (!env.isSupabaseConfigured) {
    return null;
  }
  if (!cachedClient) {
    cachedClient = createClient(env.supabaseUrl, env.supabaseAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
      },
    });
    enforceSignInLimit(cachedClient);
    clearDraftsOnSignOut(cachedClient);
  }
  return cachedClient;
}

/* ------------------------------------------------------------------ */
/* Machine + slot data (direct Supabase CRUD protected by RLS).        */
/* Every insert sends `owner_id` explicitly so `auth.uid() = owner_id`. */
/* ------------------------------------------------------------------ */

/** Slot categories allowed by the `slots.category` CHECK constraint. */
export const SLOT_CATEGORIES = [
  "chilled_beverage",
  "coffee_tea",
  "ambient_snack",
  "fresh_chilled",
] as const;

export type SlotCategory = (typeof SLOT_CATEGORIES)[number];

/** Limits mirrored from `supabase/migrations/202612010001_initial_schema.sql`. */
export const SLOT_LIMITS = {
  minCapacity: 1,
  maxCapacity: 200,
  maxPriceRm: 999999.99,
} as const;

export interface SlotRow {
  id: string;
  machine_id: string;
  selection_code: string;
  sku_code: string;
  product_name: string;
  category: SlotCategory;
  capacity: number;
  current_stock: number;
  wholesale_cost_rm: number;
  retail_price_rm: number;
  empty_earlier_flag: boolean;
}

export interface MachineWithSlots {
  id: string;
  machine_code: string;
  name: string;
  location_name: string;
  district: string;
  status: string;
  created_at: string;
  /** When the stock was last checked (saved, confirmed or read from an audit file), ISO time. */
  stock_checked_at: string;
  /** Map pin set by the owner (degrees); null until the owner pins the machine. */
  lat?: number | null;
  lng?: number | null;
  slots: SlotRow[];
}

export interface NewSlotInput {
  selection_code: string;
  product_name: string;
  category: SlotCategory;
  capacity: number;
  current_stock: number;
  wholesale_cost_rm: number;
  retail_price_rm: number;
}

export interface NewMachineInput {
  name: string;
  location_name: string;
  /** Optional map pin (degrees). Leave out when the owner skipped pinning. */
  lat?: number | null;
  lng?: number | null;
  slots: NewSlotInput[];
}

/** Thrown when a data helper is called while Supabase keys are missing. */
export class SupabaseNotConfiguredError extends Error {
  constructor() {
    super("Supabase is not configured.");
    this.name = "SupabaseNotConfiguredError";
  }
}

function requireClient(): SupabaseClient {
  const client = getSupabaseClient();
  if (!client) {
    throw new SupabaseNotConfiguredError();
  }
  return client;
}

const UNIQUE_VIOLATION = "23505";
/** How many machine numbers to try (VM-03, VM-04, ...) before a timestamp code. */
const MAX_MACHINE_CODE_ATTEMPTS = 25;

/**
 * Builds a stable SKU code from the product name, e.g. "Iced Coffee 240ml" →
 * "SKU-ICED-COFFEE-240ML". Falls back to the slot code for non-Latin names.
 */
export function makeSkuCode(productName: string, selectionCode: string): string {
  const slug = productName
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32);
  return `SKU-${slug || selectionCode.toUpperCase()}`;
}

/** Owner-facing machine number, e.g. 0 existing machines → "VM-01". */
export function makeMachineCode(existingCount: number): string {
  return `VM-${String(existingCount + 1).padStart(2, "0")}`;
}

/**
 * Lists the signed-in owner's machines with their slots, oldest first.
 * RLS guarantees only rows where `owner_id = auth.uid()` are returned.
 */
export async function listOwnerMachines(): Promise<MachineWithSlots[]> {
  const client = requireClient();
  const { data, error } = await client
    .from("machines")
    .select(
      "id, machine_code, name, location_name, district, status, created_at, stock_checked_at, lat, lng, " +
        "slots(id, machine_id, selection_code, sku_code, product_name, category, capacity, " +
        "current_stock, wholesale_cost_rm, retail_price_rm, empty_earlier_flag)",
    )
    .order("created_at", { ascending: true })
    .returns<MachineWithSlots[]>();

  if (error) {
    throw new Error(error.message);
  }

  return (data ?? []).map((machine) => ({
    ...machine,
    lat: machine.lat === null || machine.lat === undefined ? null : Number(machine.lat),
    lng: machine.lng === null || machine.lng === undefined ? null : Number(machine.lng),
    slots: [...(machine.slots ?? [])]
      .map((slot) => ({
        ...slot,
        // PostgreSQL NUMERIC values are normalised to plain numbers for RM maths.
        capacity: Number(slot.capacity),
        current_stock: Number(slot.current_stock),
        wholesale_cost_rm: Number(slot.wholesale_cost_rm),
        retail_price_rm: Number(slot.retail_price_rm),
      }))
      .sort((a, b) =>
        a.selection_code.localeCompare(b.selection_code, undefined, { numeric: true }),
      ),
  }));
}

/**
 * Creates one machine and its starter slots for the signed-in owner.
 * If the slot insert fails, the new machine row is removed again so the owner
 * never ends up with a half-saved machine. Returns the new machine id.
 */
export async function createMachineWithSlots(
  ownerId: string,
  input: NewMachineInput,
  existingMachineCount: number,
): Promise<string> {
  const client = requireClient();

  const insertMachine = (machineCode: string) =>
    client
      .from("machines")
      .insert({
        owner_id: ownerId,
        machine_code: machineCode,
        name: input.name.trim(),
        location_name: input.location_name.trim(),
        lat: input.lat ?? null,
        lng: input.lng ?? null,
      })
      .select("id")
      .single<{ id: string }>();

  // A removed machine leaves a gap (VM-01, VM-03 with 2 machines), so when the
  // number is taken, try the next one; a timestamp code is the last resort.
  let machineResult = await insertMachine(makeMachineCode(existingMachineCount));
  for (
    let attempt = 1;
    attempt < MAX_MACHINE_CODE_ATTEMPTS && machineResult.error?.code === UNIQUE_VIOLATION;
    attempt += 1
  ) {
    machineResult = await insertMachine(makeMachineCode(existingMachineCount + attempt));
  }
  if (machineResult.error?.code === UNIQUE_VIOLATION) {
    machineResult = await insertMachine(`VM-${Date.now().toString().slice(-6)}`);
  }
  if (machineResult.error || !machineResult.data) {
    throw new Error(machineResult.error?.message ?? "Machine insert returned no row.");
  }

  const machineId = machineResult.data.id;
  const { error: slotError } = await client.from("slots").insert(
    input.slots.map((slot) => ({
      owner_id: ownerId,
      machine_id: machineId,
      selection_code: slot.selection_code.trim().toUpperCase(),
      sku_code: makeSkuCode(slot.product_name, slot.selection_code),
      product_name: slot.product_name.trim(),
      category: slot.category,
      capacity: slot.capacity,
      current_stock: slot.current_stock,
      wholesale_cost_rm: slot.wholesale_cost_rm,
      retail_price_rm: slot.retail_price_rm,
    })),
  );

  if (slotError) {
    await client.from("machines").delete().eq("id", machineId);
    throw new Error(slotError.message);
  }

  return machineId;
}

/**
 * Saves (or moves) the map pin of one of the owner's machines. RLS only allows
 * the owner's own row; the database also checks the latitude/longitude range.
 */
export async function setMachineLocation(machineId: string, lat: number, lng: number): Promise<void> {
  const client = requireClient();
  const { error } = await client.from("machines").update({ lat, lng }).eq("id", machineId);
  if (error) {
    throw new Error(error.message);
  }
}

/** Thrown when a new slot reuses a slot code the machine already has. */
export class DuplicateSlotCodeError extends Error {
  constructor() {
    super("Slot code already used on this machine.");
    this.name = "DuplicateSlotCodeError";
  }
}

/**
 * Adds one new slot (item) to a machine the owner already has and returns the
 * saved row. RLS checks `owner_id = auth.uid()`; the `(machine_id, selection_code)`
 * unique rule is reported as `DuplicateSlotCodeError` so the UI can explain it.
 */
export async function addSlotToMachine(
  ownerId: string,
  machineId: string,
  slot: NewSlotInput,
): Promise<SlotRow> {
  const client = requireClient();
  const { data, error } = await client
    .from("slots")
    .insert({
      owner_id: ownerId,
      machine_id: machineId,
      selection_code: slot.selection_code.trim().toUpperCase(),
      sku_code: makeSkuCode(slot.product_name, slot.selection_code),
      product_name: slot.product_name.trim(),
      category: slot.category,
      capacity: slot.capacity,
      current_stock: slot.current_stock,
      wholesale_cost_rm: slot.wholesale_cost_rm,
      retail_price_rm: slot.retail_price_rm,
    })
    .select(
      "id, machine_id, selection_code, sku_code, product_name, category, capacity, " +
        "current_stock, wholesale_cost_rm, retail_price_rm, empty_earlier_flag",
    )
    .single<SlotRow>();

  if (error?.code === UNIQUE_VIOLATION) {
    throw new DuplicateSlotCodeError();
  }
  if (error || !data) {
    throw new Error(error?.message ?? "Slot insert returned no row.");
  }
  return {
    ...data,
    capacity: Number(data.capacity),
    current_stock: Number(data.current_stock),
    wholesale_cost_rm: Number(data.wholesale_cost_rm),
    retail_price_rm: Number(data.retail_price_rm),
  };
}

/** Item details an owner can change on an existing slot ("Change item"). */
export interface SlotDetailsInput {
  product_name: string;
  category: SlotCategory;
  /** Most items the slot holds (units, 1–200, never below the stock in it now). */
  capacity: number;
  wholesale_cost_rm: number;
  retail_price_rm: number;
}

/**
 * Saves changed item details (name, type, capacity, prices) for one slot and
 * returns the saved row. The slot code, stock and SKU stay the same, so the
 * item's past sales stay linked to it. RLS checks `owner_id = auth.uid()`, and
 * the database refuses a capacity below the current stock.
 */
export async function updateSlotDetails(slotId: string, details: SlotDetailsInput): Promise<SlotRow> {
  const client = requireClient();
  const { data, error } = await client
    .from("slots")
    .update({
      product_name: details.product_name.trim(),
      category: details.category,
      capacity: details.capacity,
      wholesale_cost_rm: details.wholesale_cost_rm,
      retail_price_rm: details.retail_price_rm,
    })
    .eq("id", slotId)
    .select(
      "id, machine_id, selection_code, sku_code, product_name, category, capacity, " +
        "current_stock, wholesale_cost_rm, retail_price_rm, empty_earlier_flag",
    )
    .single<SlotRow>();

  if (error || !data) {
    throw new Error(error?.message ?? "Slot update returned no row.");
  }
  return {
    ...data,
    capacity: Number(data.capacity),
    current_stock: Number(data.current_stock),
    wholesale_cost_rm: Number(data.wholesale_cost_rm),
    retail_price_rm: Number(data.retail_price_rm),
  };
}

/** Thrown when a delete matched no row (already removed, or not the owner's). */
export class NothingRemovedError extends Error {
  constructor() {
    super("Nothing was removed.");
    this.name = "NothingRemovedError";
  }
}

/**
 * Removes one item (slot) from a machine. Its past sales and refill records
 * stay (their `slot_id` becomes empty), so machine totals do not change. RLS
 * only lets the owner remove their own slot; a delete that matched nothing is
 * reported as `NothingRemovedError` instead of looking like success.
 */
export async function deleteSlot(slotId: string): Promise<void> {
  const client = requireClient();
  const { data, error } = await client
    .from("slots")
    .delete()
    .eq("id", slotId)
    .select("id")
    .returns<{ id: string }[]>();
  if (error) {
    throw new Error(error.message);
  }
  if (!data || data.length === 0) {
    throw new NothingRemovedError();
  }
}

/**
 * Removes one of the owner's machines. The database also removes everything
 * that belongs to it (items, sales and refill records, problem reports and
 * saved estimates) through `ON DELETE CASCADE`; saved audit files are kept
 * without the machine link. This cannot be undone. A delete that matched
 * nothing is reported as `NothingRemovedError`.
 */
export async function deleteMachine(machineId: string): Promise<void> {
  const client = requireClient();
  const { data, error } = await client
    .from("machines")
    .delete()
    .eq("id", machineId)
    .select("id")
    .returns<{ id: string }[]>();
  if (error) {
    throw new Error(error.message);
  }
  if (!data || data.length === 0) {
    throw new NothingRemovedError();
  }
}

/* ------------------------------------------------------------------ */
/* Stock check-in (VEN-20).                                            */
/* ------------------------------------------------------------------ */

export interface SlotStockChange {
  slot: SlotRow;
  /** Stock in the slot after this save (units). */
  newStock: number;
  emptyEarlier: boolean;
  /**
   * Optional: what the owner counted in the slot before refilling (units), used by
   * "Complete refill" so one save records both what sold and what was put in.
   * Must be 0 to `newStock`. Left out, a lower `newStock` is a sale and a higher
   * one is a refill, as in the normal stock update.
   */
  countedStock?: number;
}

/**
 * Splits one slot change into units sold and units put in (both 0 or more).
 * The lower of "counted" and "saved before" is where the refill starts:
 * - counted 4, saved 7, new 10 → 3 sold, 6 put in (from 4 to 10);
 * - counted 9, saved 7, new 10 → 0 sold, 3 put in (from 7: someone else had
 *   refilled 2, which is recorded with this refill).
 */
export function splitStockChange(change: SlotStockChange): {
  unitsSold: number;
  refillFrom: number;
  unitsAdded: number;
} {
  const saved = change.slot.current_stock;
  const counted = change.countedStock ?? Math.min(change.newStock, saved);
  const refillFrom = Math.min(counted, saved);
  return {
    unitsSold: saved - refillFrom,
    refillFrom,
    unitsAdded: Math.max(0, change.newStock - refillFrom),
  };
}

/** Thrown when a slot's saved stock changed (e.g. on another phone) after this phone loaded it. */
export class StockChangedError extends Error {
  constructor() {
    super("Stock was changed elsewhere.");
    this.name = "StockChangedError";
  }
}

/** PostgREST code for "this database function does not exist yet" (migration not applied). */
const FUNCTION_NOT_FOUND = "PGRST202";

/**
 * Saves a stock check-in for one machine in one database transaction through
 * the `save_stock_update` function (migration `202612050004`): sales and refill
 * logs, slot counts and the check time are all saved, or none are. The database
 * works out units sold / put in the same way as `splitStockChange`, and refuses
 * the save with `StockChangedError` if a slot's stock is no longer what this
 * phone showed. Until that migration is applied, falls back to the older
 * step-by-step save (`saveStockUpdateStepByStep`).
 * Returns the time saved as the stock check (ISO).
 */
export async function saveStockUpdate(
  ownerId: string,
  machineId: string,
  changes: SlotStockChange[],
): Promise<string> {
  const client = requireClient();
  const { data, error } = await client.rpc("save_stock_update", {
    p_machine_id: machineId,
    p_changes: changes.map((change) => ({
      slot_id: change.slot.id,
      expected_stock: change.slot.current_stock,
      new_stock: change.newStock,
      empty_earlier: change.emptyEarlier,
      counted_stock: change.countedStock ?? null,
    })),
  });
  if (error?.code === FUNCTION_NOT_FOUND) {
    return saveStockUpdateStepByStep(ownerId, machineId, changes);
  }
  if (error?.message?.includes("STOCK_CHANGED")) {
    throw new StockChangedError();
  }
  if (error) {
    throw new Error(error.message);
  }
  return typeof data === "string" ? new Date(data).toISOString() : new Date().toISOString();
}

/**
 * Older step-by-step stock save, used only while the `save_stock_update`
 * database function is not installed yet.
 * - A lower count is recorded as units sold in `sales_logs` (revenue at retail price).
 * - A higher count is recorded as a refill in `restock_logs` (cost at wholesale price).
 * - With `countedStock` (Complete refill), one slot can have both (`splitStockChange`).
 * - Then `slots.current_stock` and `slots.empty_earlier_flag` are updated.
 * If any step fails (e.g. weak signal at the machine), everything already written is
 * undone and the error is thrown, so the owner can simply tap Save again.
 * Owners count what is left first and save, then add what they refill and save again.
 * Last, `machines.stock_checked_at` is set to now. With no changes, only this
 * happens: the owner counted and confirmed the stock is still the same.
 * Returns the time saved as the stock check (ISO).
 */
async function saveStockUpdateStepByStep(
  ownerId: string,
  machineId: string,
  changes: SlotStockChange[],
): Promise<string> {
  const client = requireClient();
  const now = new Date().toISOString();

  const sales = changes
    .map((change) => ({ change, ...splitStockChange(change) }))
    .filter(({ unitsSold }) => unitsSold > 0)
    .map(({ change, unitsSold }) => {
      return {
        owner_id: ownerId,
        machine_id: machineId,
        slot_id: change.slot.id,
        sku_code: change.slot.sku_code,
        units_sold: unitsSold,
        revenue_rm: Math.round(unitsSold * change.slot.retail_price_rm * 100) / 100,
        source: "manual",
        sold_at: now,
      };
    });

  const restocks = changes
    .map((change) => ({ change, ...splitStockChange(change) }))
    .filter(({ unitsAdded }) => unitsAdded > 0)
    .map(({ change, unitsAdded, refillFrom }) => {
      return {
        owner_id: ownerId,
        machine_id: machineId,
        slot_id: change.slot.id,
        sku_code: change.slot.sku_code,
        units_added: unitsAdded,
        stock_before: refillFrom,
        stock_after: change.newStock,
        restock_cost_rm: Math.round(unitsAdded * change.slot.wholesale_cost_rm * 100) / 100,
        restocked_at: now,
      };
    });

  // Everything written so far, so it can be undone if a later step fails.
  const insertedSaleIds: string[] = [];
  const insertedRestockIds: string[] = [];
  const updatedSlots: SlotRow[] = [];

  const rollback = async (): Promise<void> => {
    // Best effort: put slots back to their old values and remove the new log rows.
    for (const slot of updatedSlots) {
      await client
        .from("slots")
        .update({ current_stock: slot.current_stock, empty_earlier_flag: slot.empty_earlier_flag })
        .eq("id", slot.id);
    }
    if (insertedSaleIds.length > 0) {
      await client.from("sales_logs").delete().in("id", insertedSaleIds);
    }
    if (insertedRestockIds.length > 0) {
      await client.from("restock_logs").delete().in("id", insertedRestockIds);
    }
  };

  const fail = async (message: string): Promise<never> => {
    await rollback();
    throw new Error(message);
  };

  if (sales.length > 0) {
    const { data, error } = await client
      .from("sales_logs")
      .insert(sales)
      .select("id")
      .returns<{ id: string }[]>();
    if (error) {
      await fail(error.message);
    }
    insertedSaleIds.push(...(data ?? []).map((row) => row.id));
  }

  if (restocks.length > 0) {
    const { data, error } = await client
      .from("restock_logs")
      .insert(restocks)
      .select("id")
      .returns<{ id: string }[]>();
    if (error) {
      await fail(error.message);
    }
    insertedRestockIds.push(...(data ?? []).map((row) => row.id));
  }

  for (const change of changes) {
    const { error } = await client
      .from("slots")
      .update({ current_stock: change.newStock, empty_earlier_flag: change.emptyEarlier })
      .eq("id", change.slot.id);
    if (error) {
      await fail(error.message);
    }
    updatedSlots.push(change.slot);
  }

  const { error: checkedError } = await client
    .from("machines")
    .update({ stock_checked_at: now })
    .eq("id", machineId);
  if (checkedError) {
    await fail(checkedError.message);
  }
  return now;
}

/* ------------------------------------------------------------------ */
/* 1-tap machine health reports (VEN-20).                              */
/* ------------------------------------------------------------------ */

/** Issue types allowed by the `health_issues.issue_type` CHECK constraint. */
export type HealthIssueType = "cooling" | "coil_jam" | "payment" | "power" | "other";

export interface HealthIssueRow {
  id: string;
  machine_id: string;
  issue_type: HealthIssueType;
  severity: string;
  status: string;
  description: string;
  reported_at: string;
}

/** Plain English descriptions stored with owner 1-tap reports. */
const QUICK_REPORT_DESCRIPTIONS: Record<HealthIssueType, string> = {
  cooling: "Fridge feels warm (owner 1-tap report)",
  coil_jam: "Slot jammed (owner 1-tap report)",
  payment: "Coin or QR payment glitch (owner 1-tap report)",
  power: "Power problem (owner 1-tap report)",
  other: "Other problem (owner 1-tap report)",
};

/** One recorded sale (units sold for a slot at a point in time). */
export interface RecentSaleRow {
  slot_id: string | null;
  units_sold: number;
  sold_at: string;
}

/**
 * Lists one machine's sales recorded since `sinceIso` (ISO timestamp), oldest first.
 * Used to give the next-visit estimate the owner's real selling speed.
 */
export async function listRecentSales(machineId: string, sinceIso: string): Promise<RecentSaleRow[]> {
  const client = requireClient();
  const { data, error } = await client
    .from("sales_logs")
    .select("slot_id, units_sold, sold_at")
    .eq("machine_id", machineId)
    .gte("sold_at", sinceIso)
    .order("sold_at", { ascending: true })
    .returns<RecentSaleRow[]>();
  if (error) {
    throw new Error(error.message);
  }
  return (data ?? []).map((row) => ({ ...row, units_sold: Number(row.units_sold) }));
}

/** Lists issues for one machine that are not yet resolved, newest first. */
export async function listOpenHealthIssues(machineId: string): Promise<HealthIssueRow[]> {
  const client = requireClient();
  const { data, error } = await client
    .from("health_issues")
    .select("id, machine_id, issue_type, severity, status, description, reported_at")
    .eq("machine_id", machineId)
    .neq("status", "resolved")
    .order("reported_at", { ascending: false })
    .returns<HealthIssueRow[]>();
  if (error) {
    throw new Error(error.message);
  }
  return data ?? [];
}

/** Saves a 1-tap issue report and returns the new row. */
export async function reportHealthIssue(
  ownerId: string,
  machineId: string,
  issueType: HealthIssueType,
): Promise<HealthIssueRow> {
  const client = requireClient();
  const { data, error } = await client
    .from("health_issues")
    .insert({
      owner_id: ownerId,
      machine_id: machineId,
      issue_type: issueType,
      severity: "moderate",
      status: "open",
      description: QUICK_REPORT_DESCRIPTIONS[issueType],
    })
    .select("id, machine_id, issue_type, severity, status, description, reported_at")
    .single<HealthIssueRow>();
  if (error || !data) {
    throw new Error(error?.message ?? "Health issue insert returned no row.");
  }
  return data;
}

/** Marks an issue as fixed. */
export async function resolveHealthIssue(issueId: string): Promise<void> {
  const client = requireClient();
  const { error } = await client
    .from("health_issues")
    .update({ status: "resolved", resolved_at: new Date().toISOString() })
    .eq("id", issueId);
  if (error) {
    throw new Error(error.message);
  }
}
