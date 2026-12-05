import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LanguageProvider } from "../i18n/LanguageContext";
import { FleetPage } from "../pages/FleetPage";
import type { RoutePlanResponse } from "../types/api";

const mocks = vi.hoisted(() => ({
  getSupabaseClient: vi.fn(),
  fetchApprovalInbox: vi.fn(),
}));

vi.mock("../lib/supabase", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/supabase")>()),
  getSupabaseClient: mocks.getSupabaseClient,
}));
vi.mock("../features/approvals/approvalData", () => ({ fetchApprovalInbox: mocks.fetchApprovalInbox }));
vi.mock("../features/fleet/ShahAlamMap", () => ({ ShahAlamMap: () => <div aria-label="Map" /> }));

const SESSION = { user: { id: "owner-test" }, access_token: "test-token" };

const WAITING_ROUTE: RoutePlanResponse = {
  ordered_stops: [{
    sequence: 1,
    machine_id: "VM-08",
    machine_name: "Hospital Shah Alam Lobby",
    lat: 3.0719,
    lng: 101.4897,
    leg_km: 2,
    action_type: "refill_and_repair",
    recommended_units: 12,
    allocated_units_by_sku: { "SKU-SPARKLING": 12 },
    is_bundled_repair: true,
    spare_parts: ["1x RELAY-C12"],
    stockout_regret_rm: 16,
    health_downtime_risk_rm: 280,
  }],
  total_distance_km: 8.5,
  estimated_travel_cost_rm: 10.2,
  estimated_stop_cost_rm: 400,
  prevented_emergency_cost_rm: 280,
  scarcity_shortages: [],
  approval_evaluation: {
    plan_id: "sample-fleet",
    tier: "tier_2_owner_approval",
    auto_approved: false,
    policy_limit_rm: 350,
    matched_rules: ["EXCEEDS_TIER1_COST_LIMIT"],
    owner_summary_en: "Refill and fix the warm fridge.",
    owner_summary_ms: "Isi semula dan baiki peti tidak sejuk.",
  },
};

function signIn(): void {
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

/** Answers every route request with a fresh copy of `route` and records each request body. */
function mockRouteApi(route: RoutePlanResponse) {
  return vi.spyOn(globalThis, "fetch").mockImplementation(async () => Response.json(route));
}

function sentFlags(fetchSpy: ReturnType<typeof mockRouteApi>): boolean[] {
  return fetchSpy.mock.calls.map((call) => JSON.parse(String(call[1]?.body)).save_for_approval);
}

function renderFleet() {
  return render(<LanguageProvider><FleetPage /></LanguageProvider>);
}

describe("Fleet trip is saved only when the owner taps Send", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.fetchApprovalInbox.mockResolvedValue({ pending: [], autoApproved: [], audit: [] });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("only previews while the slider moves, then saves once when Send is tapped", async () => {
    signIn();
    const fetchSpy = mockRouteApi(WAITING_ROUTE);
    const user = userEvent.setup();
    renderFleet();

    await user.click(screen.getByRole("checkbox", { name: /20-machine shah alam/i }));
    await screen.findByRole("button", { name: "Send this trip for approval" });
    await waitFor(() => expect(mocks.fetchApprovalInbox).toHaveBeenCalled());
    const inboxLoads = mocks.fetchApprovalInbox.mock.calls.length;

    fireEvent.change(screen.getByRole("slider", { name: "Sparkling Water Depot Stock" }), {
      target: { value: "60" },
    });
    await waitFor(() => expect(fetchSpy).toHaveBeenCalledTimes(2));
    expect(sentFlags(fetchSpy)).toEqual([false, false]);
    expect(mocks.fetchApprovalInbox).toHaveBeenCalledTimes(inboxLoads);

    await user.click(await screen.findByRole("button", { name: "Send this trip for approval" }));
    expect(await screen.findByText("Sent. It is waiting for your OK in step 3.")).toBeInTheDocument();
    expect(sentFlags(fetchSpy)).toEqual([false, false, true]);
    expect(JSON.parse(String(fetchSpy.mock.calls[2][1]?.body)).warehouse_stock_by_sku).toEqual({
      "SKU-SPARKLING": 43,
    });
    await waitFor(() => expect(mocks.fetchApprovalInbox).toHaveBeenCalledTimes(inboxLoads + 1));
    expect(screen.getByRole("button", { name: "Send this trip for approval" })).toBeDisabled();

    // A new slider value is a different trip: the old "Sent" note goes and Send works again.
    fireEvent.change(screen.getByRole("slider", { name: "Sparkling Water Depot Stock" }), {
      target: { value: "70" },
    });
    expect(await screen.findByRole("button", { name: "Send this trip for approval" })).toBeEnabled();
    expect(screen.queryByText("Sent. It is waiting for your OK in step 3.")).not.toBeInTheDocument();
  });

  it("says a small trip was approved by itself", async () => {
    signIn();
    mockRouteApi({
      ...WAITING_ROUTE,
      approval_evaluation: { ...WAITING_ROUTE.approval_evaluation, tier: "tier_1_auto", auto_approved: true },
    });
    const user = userEvent.setup();
    renderFleet();

    await user.click(screen.getByRole("checkbox", { name: /20-machine shah alam/i }));
    await user.click(await screen.findByRole("button", { name: "Send this trip for approval" }));
    expect(
      await screen.findByText("Saved. This small trip was approved by itself. See it in your history in step 3."),
    ).toBeInTheDocument();
  });

  it("shows a clear message when sending fails, in Bahasa Melayu too", async () => {
    signIn();
    const fetchSpy = mockRouteApi(WAITING_ROUTE);
    const user = userEvent.setup();
    render(<LanguageProvider initialLanguage="ms"><FleetPage /></LanguageProvider>);

    await user.click(screen.getByRole("checkbox"));
    const send = await screen.findByRole("button", { name: "Hantar perjalanan ini untuk kelulusan" });
    fetchSpy.mockRejectedValueOnce(new TypeError("offline"));
    await user.click(send);
    expect(
      await screen.findByText("Kami tidak dapat menghantar perjalanan ini. Sila cuba lagi."),
    ).toBeInTheDocument();
  });

  it("does not offer Send to a guest who is not signed in", async () => {
    mocks.getSupabaseClient.mockReturnValue(null);
    const fetchSpy = mockRouteApi(WAITING_ROUTE);
    const user = userEvent.setup();
    renderFleet();

    await user.click(screen.getByRole("checkbox", { name: /20-machine shah alam/i }));
    expect(await screen.findByText("1x RELAY-C12")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Send this trip for approval" })).not.toBeInTheDocument();
    expect(sentFlags(fetchSpy)).toEqual([false]);
  });
});
