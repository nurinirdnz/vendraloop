import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LanguageProvider } from "../i18n/LanguageContext";
import { FleetPage } from "../pages/FleetPage";
import type { RoutePlanResponse } from "../types/api";

const mocks = vi.hoisted(() => ({
  getSupabaseClient: vi.fn(),
  fetchApprovalInbox: vi.fn(),
  listOwnerMachines: vi.fn(),
}));

vi.mock("../lib/supabase", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/supabase")>()),
  getSupabaseClient: mocks.getSupabaseClient,
  listOwnerMachines: mocks.listOwnerMachines,
}));
vi.mock("../features/approvals/approvalData", () => ({ fetchApprovalInbox: mocks.fetchApprovalInbox }));
vi.mock("../features/fleet/ShahAlamMap", () => ({ ShahAlamMap: () => <div aria-label="Map" /> }));
vi.mock("../features/fleet/OwnerMachinesMap", () => ({ OwnerMachinesMap: () => <div aria-label="Own machines map" /> }));

const SESSION = { user: { id: "owner-test" }, access_token: "test-token" };

const ROUTE: RoutePlanResponse = {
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

describe("Fleet sample fleet is for guests only", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.fetchApprovalInbox.mockResolvedValue({ pending: [], autoApproved: [], audit: [] });
    mocks.listOwnerMachines.mockResolvedValue([{
      id: "vm-mine", machine_code: "VM-01", name: "Library machine", location_name: "Blok A",
      district: "Shah Alam", status: "active", created_at: "2026-12-01T00:00:00Z",
      stock_checked_at: "2026-12-01T00:00:00Z", lat: 3.0697, lng: 101.5037, slots: [],
    }]);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("shows a signed-in owner their own machines map, and hides the sample fleet, example button and sample files", async () => {
    signIn();
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async () => Response.json(ROUTE));
    render(<LanguageProvider><FleetPage /></LanguageProvider>);

    expect(await screen.findByRole("heading", { name: "Your machines on the map" })).toBeInTheDocument();
    expect(await screen.findByLabelText("Own machines map")).toBeInTheDocument();
    expect(screen.getByText(/Planning a driving route between your machines is not ready yet./)).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "1. Save a machine file (optional)" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "2. Review and approve trips" })).toBeInTheDocument();

    expect(screen.queryByRole("checkbox", { name: /demo: 20 machines in shah alam/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Show me an example (half stock)" })).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Map")).not.toBeInTheDocument();
    expect(screen.queryByText("Simulated sample files")).not.toBeInTheDocument();
    await waitFor(() => expect(mocks.fetchApprovalInbox).toHaveBeenCalled());
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("explains it in Bahasa Melayu", async () => {
    signIn();
    render(<LanguageProvider initialLanguage="ms"><FleetPage /></LanguageProvider>);
    expect(await screen.findByRole("heading", { name: "Mesin anda di peta" })).toBeInTheDocument();
    expect(screen.getByText(/Demo 20 mesin Shah Alam hanya dipaparkan apabila anda log keluar./)).toBeInTheDocument();
  });

  it("still lets a guest try the sample fleet, and never asks to save it", async () => {
    mocks.getSupabaseClient.mockReturnValue(null);
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async () => Response.json(ROUTE));
    const user = userEvent.setup();
    render(<LanguageProvider><FleetPage /></LanguageProvider>);

    expect(await screen.findByLabelText("Map")).toBeInTheDocument();
    expect(screen.getByText("Simulated sample files")).toBeInTheDocument();
    await user.click(screen.getByRole("checkbox", { name: /demo: 20 machines in shah alam/i }));
    expect(await screen.findByText("1x RELAY-C12")).toBeInTheDocument();
    fireEvent.change(screen.getByRole("slider", { name: "Sparkling water in your store room" }), {
      target: { value: "60" },
    });
    await waitFor(() => expect(fetchSpy).toHaveBeenCalledTimes(2));
    for (const call of fetchSpy.mock.calls) {
      expect(JSON.parse(String(call[1]?.body))).not.toHaveProperty("save_for_approval");
    }
    expect(
      screen.getByText(
        "This is a sample trip to show how planning works. It is not saved to your account and will not appear in your approval inbox.",
      ),
    ).toHaveAttribute("data-sample", "true");
    expect(screen.queryByRole("heading", { name: "Your machines on the map" })).not.toBeInTheDocument();
  });
});
