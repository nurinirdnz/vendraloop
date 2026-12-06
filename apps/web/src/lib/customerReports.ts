import { getFrontendEnv } from "./env";
import { getSupabaseClient, type HealthIssueRow } from "./supabase";

/*
 * Customer problem reports sent from the QR sticker on a machine.
 * Database side: supabase/migrations/202612050005_customer_reports.sql.
 * Customers (not signed in) can only call `get_report_machine` and
 * `submit_customer_report`; owners read and update their own reports under RLS.
 */

/** What the customer can pick on the form, matching the database CHECK. */
export const CUSTOMER_REPORT_CATEGORIES = [
  "not_working",
  "item_stuck",
  "payment",
  "expired_damaged",
  "other",
] as const;
export type CustomerReportCategory = (typeof CUSTOMER_REPORT_CATEGORIES)[number];

/** Where an owner is with a report: new, looked at, or done. */
export type CustomerReportStatus = "pending" | "seen" | "resolved";

/** Longest note a customer can write (characters); matches the database check. */
export const MAX_REPORT_NOTE_LENGTH = 300;

/** Path of the customer report page; the sticker's QR code opens it. */
export const REPORT_PAGE_PATH = "/report";

/** One customer report as the owner sees it. */
export interface CustomerReportRow {
  id: string;
  machine_id: string;
  category: CustomerReportCategory;
  note: string | null;
  /** Digits with country code (e.g. "60123456789"), only when the customer agreed to share it. */
  phone: string | null;
  status: CustomerReportStatus;
  /** Set once the owner added it to the machine's repair problems. */
  health_issue_id: string | null;
  created_at: string;
}

/** The machine named on the customer form. */
export interface ReportMachine {
  name: string;
  locationName: string;
}

/** What the customer filled in. `phone` must already be normalised (digits with country code). */
export interface CustomerReportInput {
  token: string;
  category: CustomerReportCategory;
  note: string;
  phone: string | null;
  phoneConsent: boolean;
}

/** Why a customer report could not be sent, in a form the page can turn into words. */
export type SubmitReportFailure = "invalidLink" | "tooMany" | "failed";

/** Thrown by `submitCustomerReport`; `reason` says which message to show. */
export class SubmitReportError extends Error {
  readonly reason: SubmitReportFailure;

  constructor(reason: SubmitReportFailure) {
    super(`Customer report not sent: ${reason}`);
    this.name = "SubmitReportError";
    this.reason = reason;
  }
}

const REPORT_COLUMNS = "id, machine_id, category, note, phone, status, health_issue_id, created_at";

function requireClient() {
  const client = getSupabaseClient();
  if (!client) {
    throw new Error("Supabase is not configured.");
  }
  return client;
}

/** Full link printed on a machine's sticker, e.g. https://vendraloop.vercel.app/report/<token>. */
export function buildReportLink(token: string, origin: string = getReportLinkOrigin()): string {
  return `${origin}${REPORT_PAGE_PATH}/${token}`;
}

/** The live app. Stickers printed while testing on a computer must still work on customers' phones. */
export const PRODUCTION_APP_URL = "https://vendraloop.vercel.app";

/** Hosts that only work on the computer running the app, never on a customer's phone. */
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "0.0.0.0"]);

/**
 * Web address QR stickers point to: `VITE_PUBLIC_APP_URL` when set; otherwise
 * the address the app is open on, except a local test address, which is
 * swapped for the live app so a printed sticker never points at localhost.
 */
export function getReportLinkOrigin(
  location: Pick<Location, "origin" | "hostname"> = window.location,
  publicAppUrl: string = getFrontendEnv().publicAppUrl,
): string {
  if (publicAppUrl) {
    return publicAppUrl;
  }
  return LOCAL_HOSTS.has(location.hostname) ? PRODUCTION_APP_URL : location.origin;
}

/** True when `token` looks like a sticker code (32 lowercase hex characters), so bad links are refused early. */
export function isReportToken(token: string | undefined): token is string {
  return typeof token === "string" && /^[0-9a-f]{32}$/.test(token);
}

/**
 * Finds the machine a sticker belongs to, for the customer form heading.
 * Returns null when the link is wrong, was replaced by a new QR, or the
 * machine is no longer in use. Throws on network or setup problems.
 */
export async function getReportMachine(token: string): Promise<ReportMachine | null> {
  const client = requireClient();
  const { data, error } = await client.rpc("get_report_machine", { p_token: token });
  if (error) {
    throw new Error(error.message);
  }
  const rows = (data ?? []) as { name: string; location_name: string }[];
  const first = rows[0];
  return first ? { name: first.name, locationName: first.location_name } : null;
}

/**
 * Sends one customer report. The database checks the link, the inputs and
 * the hourly limit again, whatever the page did. Throws `SubmitReportError`.
 */
export async function submitCustomerReport(input: CustomerReportInput): Promise<void> {
  const client = getSupabaseClient();
  if (!client) {
    throw new SubmitReportError("failed");
  }
  const note = input.note.trim();
  try {
    const { error } = await client.rpc("submit_customer_report", {
      p_token: input.token,
      p_category: input.category,
      p_note: note === "" ? null : note,
      p_phone: input.phone,
      p_phone_consent: input.phone !== null && input.phoneConsent,
    });
    if (!error) return;
    if (error.message.includes("REPORT_LINK_INVALID")) throw new SubmitReportError("invalidLink");
    if (error.message.includes("TOO_MANY_REPORTS")) throw new SubmitReportError("tooMany");
    throw new SubmitReportError("failed");
  } catch (caught) {
    if (caught instanceof SubmitReportError) throw caught;
    throw new SubmitReportError("failed");
  }
}

/** Lists one machine's reports that are not done yet, newest first (owner only, via RLS). */
export async function listOpenCustomerReports(machineId: string): Promise<CustomerReportRow[]> {
  const client = requireClient();
  const { data, error } = await client
    .from("customer_reports")
    .select(REPORT_COLUMNS)
    .eq("machine_id", machineId)
    .neq("status", "resolved")
    .order("created_at", { ascending: false })
    .returns<CustomerReportRow[]>();
  if (error) {
    throw new Error(error.message);
  }
  return data ?? [];
}

/**
 * Marks a report seen or done. Done also wipes the customer's phone number in
 * the database. Returns the saved row.
 */
export async function setCustomerReportStatus(
  reportId: string,
  status: Exclude<CustomerReportStatus, "pending">,
): Promise<CustomerReportRow> {
  const client = requireClient();
  const { data, error } = await client
    .from("customer_reports")
    .update({ status })
    .eq("id", reportId)
    .select(REPORT_COLUMNS)
    .single<CustomerReportRow>();
  if (error || !data) {
    throw new Error(error?.message ?? "Customer report update returned no row.");
  }
  return data;
}

/**
 * Adds a customer report to the machine's repair problems (`health_issues`)
 * in one database step, and returns the problem. Tapping twice returns the
 * same problem instead of a second one.
 */
export async function turnReportIntoIssue(reportId: string): Promise<HealthIssueRow> {
  const client = requireClient();
  const { data, error } = await client.rpc("turn_customer_report_into_issue", {
    p_report_id: reportId,
  });
  if (error || !data) {
    throw new Error(error?.message ?? "Turning the report into a problem returned no row.");
  }
  // The function returns the whole `health_issues` row; extra columns are ignored.
  return data as HealthIssueRow;
}

/** Reads a machine's current sticker code (owner only, via RLS). */
export async function getReportToken(machineId: string): Promise<string> {
  const client = requireClient();
  const { data, error } = await client
    .from("machines")
    .select("report_token")
    .eq("id", machineId)
    .single<{ report_token: string }>();
  if (error || !data) {
    throw new Error(error?.message ?? "Machine has no sticker code.");
  }
  return data.report_token;
}

/** "Make a new QR": gives the machine a new sticker code. The old sticker stops working. */
export async function renewReportToken(machineId: string): Promise<string> {
  const client = requireClient();
  const { data, error } = await client.rpc("renew_report_token", { p_machine_id: machineId });
  if (error || typeof data !== "string") {
    throw new Error(error?.message ?? "New sticker code was not returned.");
  }
  return data;
}
