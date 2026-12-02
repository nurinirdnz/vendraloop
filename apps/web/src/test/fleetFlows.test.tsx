import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Browser, Map as LeafletMap } from "leaflet";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LanguageProvider } from "../i18n/LanguageContext";
import { FleetPage } from "../pages/FleetPage";
import type { RoutePlanResponse } from "../types/api";

vi.mock("../features/fleet/ShahAlamMap", () => ({
  ShahAlamMap: () => null,
}));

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
  estimated_stop_cost_rm: 18,
  prevented_emergency_cost_rm: 280,
  scarcity_shortages: [],
  approval_evaluation: {
    plan_id: "sample-fleet",
    tier: "tier_1_auto",
    auto_approved: true,
    policy_limit_rm: 350,
    matched_rules: [],
    owner_summary_en: "Routine refill and repair.",
    owner_summary_ms: "Isi semula dan pembaikan rutin.",
  },
};

/** Mounts the Fleet screen with the project's real language provider and API client. */
function renderFleet() {
  return render(<LanguageProvider><FleetPage /></LanguageProvider>);
}

describe("VEN-17 demo route", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("sends 20 sample machines, then shows the returned allocation and approval at 50%", async () => {
    const shortage: RoutePlanResponse = {
      ...ROUTE,
      ordered_stops: [{
        ...ROUTE.ordered_stops[0],
        allocated_units_by_sku: { "SKU-SPARKLING": 4 },
      }],
      scarcity_shortages: [{
        sku_code: "SKU-SPARKLING",
        requested: 60,
        available: 36,
        allocated_to_top_sites: ["VM-04"],
      }],
      approval_evaluation: {
        ...ROUTE.approval_evaluation,
        tier: "tier_2_owner_approval",
        auto_approved: false,
        matched_rules: ["WAREHOUSE_SHORTAGE_ORDER"],
        owner_summary_en: "Approve the new sparkling water order.",
      },
    };
    const fetch = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(Response.json(ROUTE))
      .mockResolvedValueOnce(Response.json(shortage));
    const user = userEvent.setup();
    renderFleet();

    const toggle = screen.getByRole("checkbox", { name: /20-machine shah alam/i });
    expect(toggle).toHaveAttribute("data-sample", "true");
    expect(fetch).not.toHaveBeenCalled();
    await user.click(toggle);

    expect(await screen.findByText("1x RELAY-C12")).toBeInTheDocument();
    expect(screen.getByText("Hospital Shah Alam Lobby #08")).toBeInTheDocument();
    expect(screen.getByText("Sparkling water: 12 units")).toBeInTheDocument();
    expect(screen.queryByText("Tier-2 approval required")).not.toBeInTheDocument();
    expect(fetch).toHaveBeenCalledWith(
      expect.stringMatching(/\/api\/v1\/ops\/routes\/plan$/),
      expect.objectContaining({ method: "POST" }),
    );
    const firstBody = JSON.parse(String(fetch.mock.calls[0][1]?.body));
    expect(firstBody.stops).toHaveLength(20);
    expect(firstBody.warehouse_stock_by_sku).toEqual({ "SKU-SPARKLING": 72 });

    const slider = screen.getByRole("slider", { name: "Sparkling Water Depot Stock" });
    expect(slider).toHaveAttribute("data-sample", "true");
    fireEvent.change(slider, { target: { value: "50" } });

    expect(await screen.findByText("Tier-2 approval required")).toBeInTheDocument();
    expect(screen.getByText("Sparkling water: 4 units")).toBeInTheDocument();
    expect(JSON.parse(String(fetch.mock.calls[1][1]?.body)).warehouse_stock_by_sku).toEqual({
      "SKU-SPARKLING": 36,
    });

    await user.click(toggle);
    expect(screen.queryByText("Tier-2 approval required")).not.toBeInTheDocument();
  });

  it("shows a retryable message while the backend returns 501", async () => {
    const fetch = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(Response.json({}, { status: 501 }))
      .mockResolvedValueOnce(Response.json(ROUTE));
    const user = userEvent.setup();
    renderFleet();
    await user.click(screen.getByRole("checkbox", { name: /20-machine shah alam/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/route planner is not available yet/i);
    await user.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
    expect(await screen.findByText("1x RELAY-C12")).toBeInTheDocument();
  });

  it("mounts the Leaflet pins and route line and removes the map on unmount", async () => {
    const { ShahAlamMap } = await vi.importActual<typeof import("../features/fleet/ShahAlamMap")>(
      "../features/fleet/ShahAlamMap",
    );
    const svg = Browser.svg;
    // jsdom can create SVG nodes, but lacks Leaflet’s SVG capability probe.
    Object.defineProperty(Browser, "svg", { value: true });
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(375);
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(352);
    const remove = vi.spyOn(LeafletMap.prototype, "remove");

    try {
      const { container, unmount } = render(
        <LanguageProvider>
          <ShahAlamMap showDemo orderedStops={ROUTE.ordered_stops} />
        </LanguageProvider>,
      );
      expect(container.querySelectorAll(".leaflet-marker-icon")).toHaveLength(21);
      expect(screen.getByTitle(/Hospital Shah Alam Lobby #08 · Refill \+ Repair Bundled/)).toBeInTheDocument();
      expect(container.querySelector(".leaflet-overlay-pane svg path")).not.toBeNull();

      unmount();
      expect(remove).toHaveBeenCalledOnce();
    } finally {
      Object.defineProperty(Browser, "svg", { value: svg });
    }
  });
});
