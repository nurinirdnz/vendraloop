import { render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApprovalInbox } from "../features/approvals/ApprovalInbox";
import type { ApprovalInboxData, PendingApproval } from "../features/approvals/approvalData";
import { parseTripDetails, type TripDetails } from "../features/approvals/tripDetails";
import { LanguageProvider } from "../i18n/LanguageContext";

const mocks = vi.hoisted(() => ({
  getSupabaseClient: vi.fn(),
  fetchApprovalInbox: vi.fn(),
}));

vi.mock("../lib/supabase", () => ({ getSupabaseClient: mocks.getSupabaseClient }));
vi.mock("../features/approvals/approvalData", () => ({ fetchApprovalInbox: mocks.fetchApprovalInbox }));

const SESSION = { user: { id: "owner-test" }, access_token: "test-token" };

/** A stored plan_payload as the server saves it (RoutePlanResponse JSON). */
const STORED_PAYLOAD = {
  ordered_stops: [
    {
      sequence: 2,
      machine_id: "VM-04",
      machine_name: "UiTM FSKM Computing Block",
      action_type: "refill",
      recommended_units: 30,
      allocated_units_by_sku: { "SKU-SPARKLING": 24 },
      is_bundled_repair: false,
      spare_parts: [],
    },
    {
      sequence: 1,
      machine_id: "VM-08",
      machine_name: "Hospital Shah Alam Main Lobby",
      action_type: "repair",
      recommended_units: 12,
      allocated_units_by_sku: {},
      is_bundled_repair: true,
      spare_parts: ["1x RELAY-C12"],
    },
  ],
  total_distance_km: 41.175,
  estimated_travel_cost_rm: 49.41,
  estimated_stop_cost_rm: 36,
};

function pendingWith(trip: TripDetails | null): PendingApproval {
  return {
    id: "trip-1",
    action_type: "maintenance_bundle",
    estimated_cost_rm: 85.41,
    matched_rules: ["CRITICAL_HEALTH_REVIEW"],
    owner_summary_en: "Refill and fix the warm fridge.",
    owner_summary_ms: "Isi semula dan baiki peti tidak sejuk.",
    created_at: "2026-12-05T02:52:00Z",
    trip,
  };
}

function renderInbox(approval: PendingApproval, language: "en" | "ms" = "en") {
  mocks.fetchApprovalInbox.mockResolvedValue({
    pending: [approval],
    autoApproved: [],
    audit: [],
  } satisfies ApprovalInboxData);
  return render(<LanguageProvider initialLanguage={language}><ApprovalInbox /></LanguageProvider>);
}

describe("parseTripDetails", () => {
  it("reads stops in visiting order, items to bring, parts and price parts", () => {
    const trip = parseTripDetails(STORED_PAYLOAD);
    expect(trip).not.toBeNull();
    expect(trip?.stops.map((stop) => stop.machineId)).toEqual(["VM-08", "VM-04"]);
    expect(trip?.stops[0]).toMatchObject({ action: "refill_and_repair", items: 12, spareParts: ["1x RELAY-C12"] });
    expect(trip?.stops[1]).toMatchObject({ action: "refill", items: 24 });
    expect(trip).toMatchObject({ distanceKm: 41.175, travelCostRm: 49.41, stopCostRm: 36, isSample: true });
  });

  it("does not call a trip with a real machine a sample", () => {
    const realStop = { ...STORED_PAYLOAD.ordered_stops[0], machine_id: "3f1c9a52-real-machine" };
    expect(parseTripDetails({ ...STORED_PAYLOAD, ordered_stops: [realStop] })?.isSample).toBe(false);
  });

  it.each([
    ["missing plan", null],
    ["not a route plan", { hello: "world" }],
    ["missing price parts", { ...STORED_PAYLOAD, estimated_travel_cost_rm: undefined }],
    ["negative distance", { ...STORED_PAYLOAD, total_distance_km: -1 }],
    ["broken stop", { ...STORED_PAYLOAD, ordered_stops: [{ machine_id: "VM-01" }] }],
  ])("returns null for %s instead of showing zeros", (_label, payload) => {
    expect(parseTripDetails(payload)).toBeNull();
  });
});

describe("Approval card shows where the cost comes from", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getSupabaseClient.mockReturnValue({
      auth: {
        onAuthStateChange: (callback: (event: string, value: typeof SESSION) => void) => {
          callback("INITIAL_SESSION", SESSION);
          return { data: { subscription: { unsubscribe: vi.fn() } } };
        },
        getSession: vi.fn().mockResolvedValue({ data: { session: SESSION }, error: null }),
      },
    });
  });

  it("splits the total into driving and stops, says stock is not included, and lists each machine", async () => {
    renderInbox(pendingWith(parseTripDetails(STORED_PAYLOAD)));

    expect(await screen.findByText("Refill and repair trip")).toBeInTheDocument();
    expect(screen.getByText("2 machines · 41.2 km")).toBeInTheDocument();
    expect(screen.getByText("Sample trip")).toBeInTheDocument();

    const costs = screen.getByRole("region", { name: "Where this cost comes from" });
    const money = new Intl.NumberFormat("en-MY", { style: "currency", currency: "MYR" });
    expect(within(costs).getByText("Driving (41.2 km)").nextElementSibling?.textContent).toBe(money.format(49.41));
    expect(within(costs).getByText("2 stops").nextElementSibling?.textContent).toBe(money.format(36));
    expect(within(costs).getByText("Trip total").nextElementSibling?.textContent).toBe(money.format(85.41));
    expect(within(costs).getByText(/The price of the stock you buy is not included/)).toBeInTheDocument();

    const machines = screen.getByText("Machines on this trip (2)").closest("details") as HTMLElement;
    expect(machines).toHaveAttribute("open");
    const rows = within(machines).getAllByRole("listitem");
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent("Hospital Shah Alam Main Lobby");
    expect(rows[0]).toHaveTextContent("Refill and repair · bring 12 items · bring 1x RELAY-C12");
    expect(rows[1]).toHaveTextContent("UiTM FSKM Computing Block");
    expect(rows[1]).toHaveTextContent("Refill · bring 24 items");
  });

  it("folds a long machine list so the card stays short", async () => {
    const many = Array.from({ length: 6 }, (_, index) => ({
      ...STORED_PAYLOAD.ordered_stops[0],
      sequence: index + 1,
      machine_id: `VM-0${index + 1}`,
    }));
    renderInbox(pendingWith(parseTripDetails({ ...STORED_PAYLOAD, ordered_stops: many })));

    const summary = await screen.findByText("Machines on this trip (6)");
    expect(summary.closest("details")).not.toHaveAttribute("open");
    expect(screen.getByText("6 stops")).toBeInTheDocument();
  });

  it("says the details are not available rather than showing zeros", async () => {
    renderInbox(pendingWith(null));
    expect(await screen.findByText("Trip details are not available for this plan.")).toBeInTheDocument();
    expect(screen.queryByText("Where this cost comes from")).not.toBeInTheDocument();
  });

  it("shows the breakdown in Bahasa Melayu", async () => {
    renderInbox(pendingWith(parseTripDetails(STORED_PAYLOAD)), "ms");
    expect(await screen.findByText("Dari mana kos ini datang")).toBeInTheDocument();
    expect(screen.getByText("2 mesin · 41.2 km")).toBeInTheDocument();
    expect(screen.getByText("Perjalanan contoh")).toBeInTheDocument();
    expect(screen.getByText(/Harga stok yang anda beli tidak termasuk/)).toBeInTheDocument();
    expect(screen.getByText("Mesin dalam perjalanan ini (2)")).toBeInTheDocument();
  });
});
