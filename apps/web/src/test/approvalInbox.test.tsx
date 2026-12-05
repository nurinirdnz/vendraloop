import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApprovalInbox } from "../features/approvals/ApprovalInbox";
import type { ApprovalInboxData } from "../features/approvals/approvalData";
import { LanguageProvider } from "../i18n/LanguageContext";
import { ApiClientError } from "../lib/api";

const mocks = vi.hoisted(() => ({
  getSupabaseClient: vi.fn(),
  fetchApprovalInbox: vi.fn(),
  submitApprovalDecision: vi.fn(),
}));

vi.mock("../lib/supabase", () => ({ getSupabaseClient: mocks.getSupabaseClient }));
vi.mock("../features/approvals/approvalData", () => ({ fetchApprovalInbox: mocks.fetchApprovalInbox }));
vi.mock("../lib/api", async (importOriginal) => ({
  ...await importOriginal<typeof import("../lib/api")>(),
  submitApprovalDecision: mocks.submitApprovalDecision,
}));

const OWNER_ID = "owner-test";
const APPROVAL_ID = "pending-order";
const CREATED_AT = "2026-12-03T03:00:00Z";
const SESSION = { user: { id: OWNER_ID }, access_token: "test-token" };

const PENDING: ApprovalInboxData = {
  pending: [{
    id: APPROVAL_ID,
    action_type: "scarcity_po",
    estimated_cost_rm: 375,
    matched_rules: ["WAREHOUSE_SHORTAGE_ORDER", "EXCEEDS_TIER1_COST_LIMIT"],
    owner_summary_en: "Order more sparkling water for the depot.",
    owner_summary_ms: "Pesan stok tambahan air berkarbonat untuk depot.",
    created_at: CREATED_AT,
  }],
  autoApproved: [{ id: "auto-plan", estimated_cost_rm: 120, created_at: CREATED_AT }],
  audit: [{
    id: "audit-auto",
    actor: "system_auto",
    summary: "Routine refill accepted automatically.",
    created_at: CREATED_AT,
  }],
};

/** Supplies the auth calls used by the inbox without a real owner session. */
function mockSession(session: typeof SESSION | null, submitSession = session) {
  const unsubscribe = vi.fn();
  mocks.getSupabaseClient.mockReturnValue({
    auth: {
      onAuthStateChange: (callback: (event: string, value: typeof session) => void) => {
        callback("INITIAL_SESSION", session);
        return { data: { subscription: { unsubscribe } } };
      },
      getSession: vi.fn().mockResolvedValue({ data: { session: submitSession }, error: null }),
    },
  });
}

describe("VEN-27 approval inbox", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it("shows the sign-in state without reading owner records", () => {
    mockSession(null);
    render(<LanguageProvider><ApprovalInbox /></LanguageProvider>);
    expect(screen.getByRole("link", { name: "Sign in" })).toHaveAttribute("href", "/");
    expect(mocks.fetchApprovalInbox).not.toHaveBeenCalled();
  });

  it.each([
    {
      decision: "approved",
      button: "Approve order",
      feedback: "Order approved.",
      badge: "Approved",
      auditSummary: "Depot restock approved.",
    },
    {
      decision: "rejected",
      button: "Reject plan",
      feedback: "Plan rejected.",
      badge: "Rejected",
      auditSummary: "Depot restock rejected.",
    },
  ] as const)("submits the $decision decision once and reloads the audit trail", async ({
    decision, button, feedback, badge, auditSummary,
  }) => {
    mockSession(SESSION);
    mocks.fetchApprovalInbox
      .mockResolvedValueOnce(PENDING)
      .mockResolvedValueOnce({
        pending: [],
        autoApproved: PENDING.autoApproved,
        audit: [{ id: "audit-owner", actor: "owner", summary: auditSummary, created_at: CREATED_AT }],
      } satisfies ApprovalInboxData);
    mocks.submitApprovalDecision.mockResolvedValue({
      approval_id: APPROVAL_ID,
      status: decision,
      audit_logged: true,
    });
    const user = userEvent.setup();
    render(<LanguageProvider><ApprovalInbox /></LanguageProvider>);

    expect(await screen.findByText("Routine refill accepted automatically.")).toBeInTheDocument();
    expect(screen.getByText("Auto-approved")).toBeInTheDocument();
    expect(screen.getByText("Not enough stock in your store room")).toBeInTheDocument();
    expect(screen.getByRole("table", { name: "Audit trail" })).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "Time" })).toHaveAttribute("scope", "col");
    expect(screen.getByRole("columnheader", { name: "Actor" })).toHaveAttribute("scope", "col");
    expect(screen.getByRole("columnheader", { name: "Summary" })).toHaveAttribute("scope", "col");
    await user.click(screen.getByRole("button", { name: button }));

    expect(await screen.findByText(feedback)).toBeInTheDocument();
    expect(screen.getByText(badge)).toBeInTheDocument();
    expect(await screen.findByText(auditSummary)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Approve order" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Reject plan" })).not.toBeInTheDocument();
    expect(mocks.submitApprovalDecision).toHaveBeenCalledTimes(1);
    expect(mocks.submitApprovalDecision).toHaveBeenCalledWith(
      { approval_id: APPROVAL_ID, decision },
      SESSION.access_token,
      expect.any(AbortSignal),
    );
    expect(mocks.fetchApprovalInbox).toHaveBeenCalledTimes(2);
  });

  it("keeps a rejected API request in the inbox with a bilingual error", async () => {
    mockSession(SESSION);
    mocks.fetchApprovalInbox.mockResolvedValue(PENDING);
    mocks.submitApprovalDecision.mockRejectedValue(new ApiClientError(501, "UNAVAILABLE", "Unavailable", "Belum tersedia"));
    const user = userEvent.setup();
    render(<LanguageProvider initialLanguage="ms"><ApprovalInbox /></LanguageProvider>);

    await user.click(await screen.findByRole("button", { name: "Tolak pelan" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Keputusan kelulusan belum boleh dihantar");
    expect(await screen.findByRole("button", { name: "Tolak pelan" })).toBeEnabled();
    expect(screen.getByText("Stok di stor tidak cukup")).toBeInTheDocument();
    expect(screen.queryByText("Pelan ditolak.")).not.toBeInTheDocument();
    expect(mocks.submitApprovalDecision).toHaveBeenCalledWith(
      { approval_id: APPROVAL_ID, decision: "rejected" },
      SESSION.access_token,
      expect.any(AbortSignal),
    );
  });

  it("reloads the inbox without submitting when the current account changes", async () => {
    mockSession(SESSION, { user: { id: "other-owner" }, access_token: "other-token" });
    mocks.fetchApprovalInbox.mockResolvedValue(PENDING);
    const user = userEvent.setup();
    render(<LanguageProvider><ApprovalInbox /></LanguageProvider>);

    await user.click(await screen.findByRole("button", { name: "Approve order" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Sign in again");
    await waitFor(() => expect(mocks.fetchApprovalInbox).toHaveBeenCalledTimes(2));
    expect(mocks.submitApprovalDecision).not.toHaveBeenCalled();
  });

  it("refreshes the real pending list after a new route evaluation", async () => {
    mockSession(SESSION);
    mocks.fetchApprovalInbox
      .mockResolvedValueOnce({ ...PENDING, pending: [] })
      .mockResolvedValueOnce(PENDING);
    const { rerender } = render(<LanguageProvider><ApprovalInbox /></LanguageProvider>);
    expect(await screen.findByText("There are no plans waiting for approval.")).toBeInTheDocument();

    rerender(<LanguageProvider><ApprovalInbox refreshKey={1} /></LanguageProvider>);
    expect(await screen.findByRole("button", { name: "Approve order" })).toBeInTheDocument();
    expect(mocks.fetchApprovalInbox).toHaveBeenCalledTimes(2);
    expect(mocks.submitApprovalDecision).not.toHaveBeenCalled();
  });
});
