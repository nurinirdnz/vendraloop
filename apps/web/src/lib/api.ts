import { getFrontendEnv } from "./env";
import type {
  ApiErrorBody,
  ApprovalDecisionRequest,
  ApprovalDecisionResponse,
  DexIngestResponse,
  HealthResponse,
  MachineDecisionRequest,
  MachineDecisionSignal,
  ReadinessResponse,
} from "../types/api";

/**
 * How long to wait for the server before giving up (milliseconds).
 * The Render free plan puts the server to sleep when idle, and waking it can
 * take 30-60 s. A shorter limit made the first visit of the day fail even
 * though the loading text promises "up to a minute" (VEN-39).
 */
export const REQUEST_TIMEOUT_MS = 60_000;

/**
 * Typed error raised by the centralised VendraLoop API client.
 * Preserves bilingual server messages when available.
 */
export class ApiClientError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly messageMs: string;

  constructor(statusCode: number, code: string, message: string, messageMs: string) {
    super(message);
    this.name = "ApiClientError";
    this.statusCode = statusCode;
    this.code = code;
    this.messageMs = messageMs;
  }
}

interface RequestOptions {
  method?: "GET" | "POST";
  body?: unknown;
  signal?: AbortSignal;
  baseUrl?: string;
  accessToken?: string;
}

/**
 * Sends a typed JSON request to the FastAPI backend with timeout protection
 * and consistent user-safe error mapping.
 */
export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const baseUrl = (options.baseUrl ?? getFrontendEnv().apiBaseUrl).replace(/\/+$/, "");
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  const onExternalAbort = (): void => controller.abort();
  options.signal?.addEventListener("abort", onExternalAbort);
  if (options.signal?.aborted) onExternalAbort();

  try {
    const response = await fetch(`${baseUrl}${path}`, {
      method: options.method ?? "GET",
      headers: {
        "Content-Type": "application/json",
        ...(options.accessToken ? { Authorization: `Bearer ${options.accessToken}` } : {}),
      },
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      signal: controller.signal,
    });

    if (!response.ok) {
      let parsedError: ApiErrorBody | null = null;
      try {
        const json = (await response.json()) as { error?: ApiErrorBody };
        parsedError = json.error ?? null;
      } catch {
        parsedError = null;
      }
      throw new ApiClientError(
        response.status,
        parsedError?.code ?? "REQUEST_FAILED",
        parsedError?.message ?? "We couldn't reach the server right now. Please try again.",
        parsedError?.message_ms ?? "Kami tidak dapat menghubungi pelayan sekarang. Sila cuba lagi.",
      );
    }

    return (await response.json()) as T;
  } catch (error) {
    if (error instanceof ApiClientError) {
      throw error;
    }
    if (error instanceof DOMException && error.name === "AbortError") {
      throw new ApiClientError(
        0,
        "TIMEOUT",
        "VendraLoop is taking longer than usual. It may still be starting up. Please try again in a minute.",
        "VendraLoop mengambil masa lebih lama daripada biasa. Sistem mungkin masih sedang dihidupkan. Cuba lagi dalam seminit.",
      );
    }
    throw new ApiClientError(
      0,
      "NETWORK_ERROR",
      "We couldn't connect to the VendraLoop server. Check your connection and try again.",
      "Kami tidak dapat menyambung ke pelayan VendraLoop. Semak sambungan anda dan cuba lagi.",
    );
  } finally {
    window.clearTimeout(timeoutId);
    options.signal?.removeEventListener("abort", onExternalAbort);
  }
}

/** Checks backend liveness via `GET /api/v1/health`. */
export function fetchBackendHealth(signal?: AbortSignal): Promise<HealthResponse> {
  return apiRequest<HealthResponse>("/api/v1/health", { signal });
}

let wakeRequested = false;

/**
 * Sends one quiet health check as soon as the app opens, so a sleeping server
 * (Render free plan, 30-60 s to wake) starts waking while the owner is still
 * signing in or reading Home. Runs once per page load; the result and any
 * error are ignored on purpose (screens show their own loading and errors).
 */
export function wakeServer(): void {
  if (wakeRequested) return;
  wakeRequested = true;
  fetchBackendHealth().catch(() => undefined);
}

/** Checks backend dependency readiness via `GET /api/v1/ready`. */
export function fetchBackendReadiness(signal?: AbortSignal): Promise<ReadinessResponse> {
  return apiRequest<ReadinessResponse>("/api/v1/ready", { signal });
}

/**
 * Calls `POST /api/v1/decision/recommend` to compute restock recommendations.
 * Pass the owner's Supabase `accessToken` so the server can save the forecast
 * log under that verified owner; guests may leave it out.
 */
export function fetchDecisionRecommendation(
  payload: MachineDecisionRequest,
  signal?: AbortSignal,
  accessToken?: string,
): Promise<MachineDecisionSignal> {
  return apiRequest<MachineDecisionSignal>("/api/v1/decision/recommend", {
    method: "POST",
    body: payload,
    signal,
    accessToken,
  });
}

/** Parses an audit preview without persisting it to a machine account. */
export function ingestDexFile(
  filename: string,
  rawContent: string,
  signal?: AbortSignal,
): Promise<DexIngestResponse> {
  return apiRequest<DexIngestResponse>("/api/v1/ops/ingest/dex", {
    method: "POST",
    body: { filename, raw_content: rawContent, persist: false },
    signal,
  });
}

/**
 * Saves an audit file to one of the signed-in owner's machines. The server checks
 * the machine is the owner's, updates matching slot stock, records machine
 * problems, and replies with how many slots were updated.
 */
export function saveDexFileToMachine(
  filename: string,
  rawContent: string,
  machineId: string,
  accessToken: string,
  signal?: AbortSignal,
): Promise<DexIngestResponse> {
  return apiRequest<DexIngestResponse>("/api/v1/ops/ingest/dex", {
    method: "POST",
    body: { filename, raw_content: rawContent, machine_id: machineId, persist: true },
    accessToken,
    signal,
  });
}

/** Sends an explicit owner decision to the server, which persists it and appends the audit entry. */
export function submitApprovalDecision(
  payload: ApprovalDecisionRequest,
  accessToken: string,
  signal?: AbortSignal,
): Promise<ApprovalDecisionResponse> {
  return apiRequest<ApprovalDecisionResponse>("/api/v1/ops/approvals/decide", {
    method: "POST",
    body: payload,
    accessToken,
    signal,
  });
}
