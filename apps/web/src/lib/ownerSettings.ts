import { getSupabaseClient, SupabaseNotConfiguredError } from "./supabase";

/** The `owner_settings` columns the app reads (one row per owner). */
interface OwnerSettingsRow {
  /** Restock budget in RM, or null when the owner has not set one. */
  restock_budget_rm: number | string | null;
}

/**
 * Loads the owner's saved Restock budget (RM) from `owner_settings`.
 * Returns null when no row or no budget is saved. RLS only returns the
 * signed-in owner's own row.
 *
 * @throws Error when Supabase is not set up or the request fails.
 */
export async function loadRestockBudget(ownerId: string): Promise<number | null> {
  const client = getSupabaseClient();
  if (!client) throw new SupabaseNotConfiguredError();
  const { data, error } = await client
    .from("owner_settings")
    .select("restock_budget_rm")
    .eq("owner_id", ownerId)
    .maybeSingle<OwnerSettingsRow>();
  if (error) throw new Error(error.message);
  if (!data || data.restock_budget_rm === null) return null;
  // Postgres NUMERIC can arrive as a string; turn it back into ringgit.
  const budget = Number(data.restock_budget_rm);
  return Number.isFinite(budget) ? budget : null;
}

/**
 * Saves (creates or updates) the owner's Restock budget in RM. Pass null to
 * clear it. The database also refuses negative amounts.
 *
 * @throws Error when Supabase is not set up or the save fails.
 */
export async function saveRestockBudget(ownerId: string, budgetRm: number | null): Promise<void> {
  const client = getSupabaseClient();
  if (!client) throw new SupabaseNotConfiguredError();
  const { error } = await client
    .from("owner_settings")
    .upsert({ owner_id: ownerId, restock_budget_rm: budgetRm }, { onConflict: "owner_id" });
  if (error) throw new Error(error.message);
}

/** The owner's repair person, used for the WhatsApp repair message. */
export interface RepairContact {
  name: string;
  /** Digits with the country code, e.g. "60123456789" (the WhatsApp link format). */
  phone: string;
}

interface RepairContactRow {
  repair_contact_name: string | null;
  repair_contact_phone: string | null;
}

/**
 * Loads the owner's saved repair person from `owner_settings`. Returns null
 * when none is saved. RLS only returns the signed-in owner's own row.
 *
 * @throws Error when Supabase is not set up or the request fails.
 */
export async function loadRepairContact(ownerId: string): Promise<RepairContact | null> {
  const client = getSupabaseClient();
  if (!client) throw new SupabaseNotConfiguredError();
  const { data, error } = await client
    .from("owner_settings")
    .select("repair_contact_name, repair_contact_phone")
    .eq("owner_id", ownerId)
    .maybeSingle<RepairContactRow>();
  if (error) throw new Error(error.message);
  if (!data?.repair_contact_name || !data.repair_contact_phone) return null;
  return { name: data.repair_contact_name, phone: data.repair_contact_phone };
}

/**
 * Saves (creates or updates) the owner's repair person. Only touches the repair
 * columns, so the Restock budget stays as it is. The database refuses an empty
 * name or a phone that is not 8–15 digits.
 *
 * @throws Error when Supabase is not set up or the save fails.
 */
export async function saveRepairContact(ownerId: string, contact: RepairContact): Promise<void> {
  const client = getSupabaseClient();
  if (!client) throw new SupabaseNotConfiguredError();
  const { error } = await client.from("owner_settings").upsert(
    {
      owner_id: ownerId,
      repair_contact_name: contact.name,
      repair_contact_phone: contact.phone,
    },
    { onConflict: "owner_id" },
  );
  if (error) throw new Error(error.message);
}
