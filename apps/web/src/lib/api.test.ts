import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiClientError, apiRequest, submitApprovalDecision } from "./api";

describe("Centralised API client", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("parses JSON payloads on HTTP 200", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ status: "ok" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    const data = await apiRequest<{ status: string }>("/api/v1/health", {
      baseUrl: "http://localhost:8000",
    });
    expect(data.status).toBe("ok");
  });

  it("surfaces bilingual backend error messages inside ApiClientError", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          error: {
            code: "VALIDATION_ERROR",
            message: "Some details are missing or incorrect.",
            message_ms: "Beberapa maklumat tidak lengkap.",
            request_id: "req-123",
            details: [],
          },
        }),
        { status: 422, headers: { "Content-Type": "application/json" } },
      ),
    );

    await expect(
      apiRequest("/api/v1/decision/recommend", {
        method: "POST",
        body: {},
        baseUrl: "http://localhost:8000",
      }),
    ).rejects.toMatchObject({
      name: "ApiClientError",
      statusCode: 422,
      code: "VALIDATION_ERROR",
      messageMs: "Beberapa maklumat tidak lengkap.",
    });

    await expect(
      apiRequest("/api/v1/decision/recommend", {
        method: "POST",
        body: {},
        baseUrl: "http://localhost:8000",
      }),
    ).rejects.toBeInstanceOf(ApiClientError);
  });

  it("sends the authenticated approval decision to the documented endpoint", async () => {
    const response = { approval_id: "pending-order", status: "approved", audit_logged: true };
    const fetch = vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json(response));
    const decision = { approval_id: "pending-order", decision: "approved" } as const;

    await expect(submitApprovalDecision(decision, "test-token")).resolves.toEqual(response);
    expect(fetch).toHaveBeenCalledWith(
      expect.stringMatching(/\/api\/v1\/ops\/approvals\/decide$/),
      expect.objectContaining({
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer test-token" },
        body: JSON.stringify(decision),
      }),
    );
  });
});
