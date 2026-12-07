import { getSupabaseClient } from "../../lib/supabase";
import { PRIVACY_VERSION, TERMS_VERSION, TRAINING_VERSION } from "./documents";

export interface LegalStatus {
  terms_version: string;
  privacy_version: string;
  training_version: string;
  accepted_at: string | null;
  is_demo: boolean;
  training_allowed: boolean;
}

type LegalCall =
  | { name: "get_legal_status" }
  | { name: "accept_legal_documents"; params: { p_terms_version: string; p_privacy_version: string } }
  | { name: "set_model_training_preference"; params: { p_version: string; p_allowed: boolean } };

/** Checks that a server response can be used as an authoritative legal status. */
function parseStatus(value: unknown): LegalStatus {
  if (typeof value !== "object" || value === null) throw new Error("Invalid legal status");
  const row = value as Record<string, unknown>;
  if (
    typeof row.terms_version !== "string" ||
    typeof row.privacy_version !== "string" ||
    typeof row.training_version !== "string" ||
    (row.accepted_at !== null && (typeof row.accepted_at !== "string" || !Number.isFinite(Date.parse(row.accepted_at)))) ||
    typeof row.is_demo !== "boolean" ||
    typeof row.training_allowed !== "boolean"
  ) throw new Error("Invalid legal status");

  return {
    terms_version: row.terms_version,
    privacy_version: row.privacy_version,
    training_version: row.training_version,
    accepted_at: row.accepted_at,
    is_demo: row.is_demo,
    training_allowed: row.training_allowed,
  };
}

/** Reads or changes only the current signed-in owner's record through Supabase. */
async function requestStatus(call: LegalCall): Promise<LegalStatus> {
  const client = getSupabaseClient();
  if (!client) throw new Error("Legal service unavailable");
  const { data, error } = await (call.name === "get_legal_status"
    ? client.rpc(call.name)
    : client.rpc(call.name, call.params));
  if (error) throw new Error("Legal request failed");
  return parseStatus(data);
}

/** Fetches the owner-specific receipt for the active release. */
export function getLegalStatus(): Promise<LegalStatus> {
  return requestStatus({ name: "get_legal_status" });
}

/** Checks that the browser displays the same documents the server requires. */
export function displaysCurrentDocuments(status: LegalStatus): boolean {
  return status.terms_version === TERMS_VERSION && status.privacy_version === PRIVACY_VERSION;
}

/** Records the displayed versions. Supabase supplies the owner and timestamp. */
export function acceptLegalDocuments(): Promise<LegalStatus> {
  return requestStatus({
    name: "accept_legal_documents",
    params: { p_terms_version: TERMS_VERSION, p_privacy_version: PRIVACY_VERSION },
  });
}

/** Saves or withdraws the current training choice independently of the legal receipt. */
export function saveTrainingPreference(allowed: boolean): Promise<LegalStatus> {
  return requestStatus({
    name: "set_model_training_preference",
    params: { p_version: TRAINING_VERSION, p_allowed: allowed },
  });
}
