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
