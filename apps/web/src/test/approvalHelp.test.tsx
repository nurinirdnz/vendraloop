import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApprovalInbox } from "../features/approvals/ApprovalInbox";
import type { ApprovalInboxData } from "../features/approvals/approvalData";
import { LanguageProvider } from "../i18n/LanguageContext";

const mocks = vi.hoisted(() => ({
  getSupabaseClient: vi.fn(),
  fetchApprovalInbox: vi.fn(),
  submitApprovalDecision: vi.fn(),
}));

vi.mock("../lib/supabase", () => ({ getSupabaseClient: mocks.getSupabaseClient }));
vi.mock("../features/approvals/approvalData", () => ({ fetchApprovalInbox: mocks.fetchApprovalInbox }));
vi.mock("../lib/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/api")>()),
  submitApprovalDecision: mocks.submitApprovalDecision,
}));

const OWNER_ID = "owner-test";
const SESSION = { user: { id: OWNER_ID }, access_token: "test-token" };
const CREATED_AT = "2026-12-03T03:00:00Z";

const PENDING: ApprovalInboxData = {
  pending: [
    {
      id: "pending-trip",
      action_type: "maintenance_bundle",
      estimated_cost_rm: 420,
      matched_rules: ["EXCEEDS_TIER1_COST_LIMIT"],
      owner_summary_en: "Refill 3 machines and fix the warm fridge on the way.",
      owner_summary_ms: "Isi 3 mesin dan baiki peti tidak sejuk dalam perjalanan.",
      created_at: CREATED_AT,
    },
  ],
  autoApproved: [],
  audit: [],
};

function mockSession() {
  mocks.getSupabaseClient.mockReturnValue({
    auth: {
      onAuthStateChange: (callback: (event: string, value: typeof SESSION) => void) => {
        callback("INITIAL_SESSION", SESSION);
        return { data: { subscription: { unsubscribe: vi.fn() } } };
      },
      getSession: vi.fn().mockResolvedValue({ data: { session: SESSION }, error: null }),
    },
  });
}

describe("Approval inbox explains itself (#5)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSession();
    mocks.fetchApprovalInbox.mockResolvedValue(PENDING);
  });

  it("says why plans wait here and what each button does, before anything is pressed", async () => {
    render(
      <LanguageProvider>
        <ApprovalInbox />
      </LanguageProvider>,
    );

    expect(
      screen.getByText(/Plans over RM\s?350\.00, depot stock orders and urgent repairs require approval/),
    ).toBeInTheDocument();
    const approve = await screen.findByRole("button", { name: "Approve order" });
    expect(screen.getByText("Approval required")).toBeInTheDocument();
    const reject = screen.getByRole("button", { name: "Reject plan" });
    expect(approve).toHaveAccessibleDescription(
      "Approving this trip saves your decision in the activity record. You still place and pay for any orders yourself.",
    );
    expect(reject).toHaveAccessibleDescription(
      "Reject plan: cancels this trip and saves it in your history. Nothing is bought.",
    );
    expect(mocks.submitApprovalDecision).not.toHaveBeenCalled();
  });

  it("gives a clear next step after Reject, with links to Machines and a new trip", async () => {
    mocks.submitApprovalDecision.mockResolvedValue({
      approval_id: "pending-trip",
      status: "rejected",
      audit_logged: true,
    });
    const user = userEvent.setup();
    render(
      <LanguageProvider>
        <ApprovalInbox />
      </LanguageProvider>,
    );

    await user.click(await screen.findByRole("button", { name: "Reject plan" }));

    expect(await screen.findByText("Plan rejected.")).toBeInTheDocument();
    expect(
      screen.getByText(
        "Saved to your history below. This trip is cancelled. If you still need to visit, update your stock in Machines and check your Restock list.",
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Update stock in Machines" })).toHaveAttribute("href", "/machines");
    expect(screen.getByRole("link", { name: "Open Restock list" })).toHaveAttribute("href", "/shopping");
    // The Fleet sample cannot make a real trip, so there is no "plan a new trip" link.
    expect(screen.queryByRole("link", { name: "Plan a new trip" })).not.toBeInTheDocument();
  });

  it("explains the buttons in Bahasa Melayu", async () => {
    render(
      <LanguageProvider initialLanguage="ms">
        <ApprovalInbox />
      </LanguageProvider>,
    );
    const reject = await screen.findByRole("button", { name: "Tolak pelan" });
    expect(reject).toHaveAccessibleDescription(
      "Tolak pelan: batalkan perjalanan ini dan simpan dalam rekod anda. Tiada apa-apa yang dibeli.",
    );
    expect(screen.getByText("Kelulusan diperlukan")).toBeInTheDocument();
    expect(screen.getByText(/Pelan rutin yang memenuhi syarat diluluskan secara automatik\./)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Luluskan pesanan" })).toHaveAccessibleDescription(
      "Apabila anda meluluskan perjalanan ini, keputusan disimpan dalam rekod aktiviti. Anda masih perlu membuat pesanan dan bayaran sendiri.",
    );
  });
});
