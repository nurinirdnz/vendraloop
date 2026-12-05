import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Browser, Map as LeafletMap } from "leaflet";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DexUploader } from "../features/dex/DexUploader";
import { SAMPLE_AUDITS } from "../features/dex/sampleAudits";
import { LanguageProvider } from "../i18n/LanguageContext";
import { FleetPage } from "../pages/FleetPage";
import type { DexIngestResponse, RoutePlanResponse } from "../types/api";

vi.mock("../features/fleet/ShahAlamMap", () => ({
  ShahAlamMap: ({ sampleAudits }: { sampleAudits?: Record<string, DexIngestResponse> }) => (
    <div aria-label="Map audit snapshot">{Object.keys(sampleAudits ?? {}).join(", ")}</div>
  ),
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

const COOLING_AUDIT: DexIngestResponse = {
  machine_code: "VM-08",
  machine_name: "Hospital Shah Alam Main Lobby",
  file_format: "dex",
  parsed_slots: [{
    selection_code: "102",
    sku_code: "SKU-SPARKLING",
    price_rm: 3.5,
    vends_since_reset: 11,
    estimated_stock: 9,
  }],
  detected_faults: [{
    event_code: "COMPRESSOR_TEMP_DRIFT",
    severity: "warning",
    summary_en: "The cooling temperature has increased.",
    summary_ms: "Suhu mesin telah meningkat.",
    recommended_spare_part: "1x RELAY-C12",
    estimated_repair_risk_rm: 280,
  }],
  warnings: [],
  persisted: false,
};

const STOCKOUT_AUDIT: DexIngestResponse = {
  ...COOLING_AUDIT,
  machine_code: "VM-04",
  machine_name: "UiTM FSKM Computing Block",
  detected_faults: [{
    event_code: "COIL_101_VEND_JAM",
    severity: "warning",
    summary_en: "Slot 101 jammed.",
    summary_ms: "Slot 101 tersekat.",
    estimated_repair_risk_rm: 85,
  }],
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
      estimated_travel_cost_rm: 13.45,
      prevented_emergency_cost_rm: 321.75,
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

    const toggle = await screen.findByRole("checkbox", { name: /demo: 20 machines in shah alam/i });
    expect(toggle).toHaveAttribute("data-sample", "true");
    expect(fetch).not.toHaveBeenCalled();
    await user.click(toggle);

    expect(await screen.findByText("1x RELAY-C12")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Proposed route" }).closest("section")).toHaveAttribute("data-sample", "true");
    expect(screen.getByText("Hospital Shah Alam Lobby #08")).toBeInTheDocument();
    expect(screen.getByText("Sparkling water: 12 units")).toBeInTheDocument();
    expect(screen.queryByText("Needs your approval")).not.toBeInTheDocument();
    expect(fetch).toHaveBeenCalledWith(
      expect.stringMatching(/\/api\/v1\/ops\/routes\/plan$/),
      expect.objectContaining({ method: "POST" }),
    );
    const firstBody = JSON.parse(String(fetch.mock.calls[0][1]?.body));
    expect(firstBody.stops).toHaveLength(20);
    expect(firstBody.warehouse_stock_by_sku).toEqual({ "SKU-SPARKLING": 72 });

    const slider = screen.getByRole("slider", { name: "Sparkling water in your store room" });
    expect(slider).toHaveAttribute("data-sample", "true");
    fireEvent.change(slider, { target: { value: "50" } });

    expect(await screen.findByText("Needs your approval")).toBeInTheDocument();
    expect(screen.getByText("Sparkling water: 4 units")).toBeInTheDocument();
    const money = new Intl.NumberFormat("en-MY", { style: "currency", currency: "MYR" });
    expect(screen.getByText("Estimated travel cost").nextElementSibling?.textContent).toBe(
      money.format(shortage.estimated_travel_cost_rm),
    );
    expect(screen.getByText("Emergency repair costs you may avoid (estimate)").nextElementSibling?.textContent).toBe(
      money.format(shortage.prevented_emergency_cost_rm),
    );
    expect(JSON.parse(String(fetch.mock.calls[1][1]?.body)).warehouse_stock_by_sku).toEqual({
      "SKU-SPARKLING": 36,
    });

    await user.click(toggle);
    expect(screen.queryByText("Needs your approval")).not.toBeInTheDocument();
  });

  it("shows a retryable message while the backend returns 501", async () => {
    const fetch = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(Response.json({}, { status: 501 }))
      .mockResolvedValueOnce(Response.json(ROUTE));
    const user = userEvent.setup();
    renderFleet();
    await user.click(await screen.findByRole("checkbox", { name: /demo: 20 machines in shah alam/i }));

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
      const { container, rerender, unmount } = render(
        <LanguageProvider>
          <ShahAlamMap showDemo orderedStops={ROUTE.ordered_stops} />
        </LanguageProvider>,
      );
      const mapRegion = screen.getByRole("region", { name: "Interactive Shah Alam fleet map" });
      expect(mapRegion).toHaveAttribute("data-sample", "true");
      expect(container.querySelectorAll(".leaflet-marker-icon")).toHaveLength(21);
      expect(screen.getByTitle(/Hospital Shah Alam Lobby #08 · Refill and repair in one trip/)).toBeInTheDocument();
      expect(container.querySelector(".leaflet-overlay-pane svg path")).not.toBeNull();

      rerender(
        <LanguageProvider>
          <ShahAlamMap showDemo orderedStops={ROUTE.ordered_stops} sampleAudits={{ "VM-08": COOLING_AUDIT }} />
        </LanguageProvider>,
      );
      fireEvent.click(screen.getByTitle(/Hospital Shah Alam Lobby #08 .*Sample audit loaded/));
      const popup = container.querySelector(".leaflet-popup-content");
      expect(popup).toHaveTextContent("Stock: 9");
      expect(popup).toHaveTextContent("1x RELAY-C12");

      rerender(
        <LanguageProvider>
          <ShahAlamMap showDemo={false} orderedStops={[]} />
        </LanguageProvider>,
      );
      expect(mapRegion).not.toHaveAttribute("data-sample");
      expect(container.querySelectorAll(".leaflet-marker-icon")).toHaveLength(1);
      expect(container.querySelector(".leaflet-overlay-pane svg path")).toBeNull();
      expect(container.querySelector(".leaflet-popup-content")).toBeNull();

      unmount();
      expect(remove).toHaveBeenCalledOnce();
    } finally {
      Object.defineProperty(Browser, "svg", { value: svg });
    }
  });
});

describe("VEN-23 machine audits", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("uploads both sample fixtures and refreshes the matching demo machines", async () => {
    const uploadBodies: { filename: string; raw_content: string; persist: boolean }[] = [];
    const plannedBodies: { stops: { machine_id: string; health_downtime_risk_rm: number }[] }[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (url, init) => {
      if (String(url).endsWith("/ops/ingest/dex")) {
        const body = JSON.parse(String(init?.body)) as (typeof uploadBodies)[number];
        uploadBodies.push(body);
        return Response.json(body.filename === SAMPLE_AUDITS[0].filename ? STOCKOUT_AUDIT : COOLING_AUDIT);
      }
      plannedBodies.push(JSON.parse(String(init?.body)));
      return Response.json(ROUTE);
    });
    const user = userEvent.setup();
    renderFleet();

    const stockout = screen.getByRole("button", { name: /try a sample file.*uitm fskm/i });
    const cooling = screen.getByRole("button", { name: /try a sample file.*hospital shah alam/i });
    expect(stockout).toHaveAttribute("data-sample", "true");
    await user.click(stockout);
    expect(await screen.findByText("COIL_101_VEND_JAM")).toBeInTheDocument();
    expect(screen.getByLabelText("Map audit snapshot")).toHaveTextContent("VM-04");
    await waitFor(() => expect(plannedBodies[0]?.stops).toContainEqual(expect.objectContaining({
      machine_id: "VM-04",
      health_downtime_risk_rm: 85,
    })));

    cooling.focus();
    await user.keyboard("{Enter}");
    expect(await screen.findByText("COMPRESSOR_TEMP_DRIFT")).toBeInTheDocument();
    expect(screen.getByText(/stock: 9 · price:/i)).toHaveTextContent(/3\.50/);
    expect(screen.getAllByText("1x RELAY-C12").length).toBeGreaterThan(0);
    expect(screen.getByLabelText("Map audit snapshot")).toHaveTextContent("VM-04, VM-08");
    expect(uploadBodies).toEqual(SAMPLE_AUDITS.map((file) => ({
      filename: file.filename,
      raw_content: file.content,
      persist: false,
    })));
  });

  it("recognises a dropped Windows copy of a sample and keeps a regular CSV as a preview", async () => {
    const fetch = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(Response.json(STOCKOUT_AUDIT))
      .mockResolvedValueOnce(Response.json({ ...STOCKOUT_AUDIT, file_format: "csv", detected_faults: [] }));
    const parsed = vi.fn();
    render(<LanguageProvider><DexUploader onParsed={parsed} /></LanguageProvider>);
    const dropZone = screen.getByText(/or drop one/i).closest("[data-dragging]");
    if (!dropZone) throw new Error("Missing file drop zone");

    const windowsSample = SAMPLE_AUDITS[0].content.replace(/\r?\n/g, "\r\n");
    fireEvent.drop(dropZone, { dataTransfer: { files: [new File([windowsSample], "audit.txt")] } });
    expect(await screen.findByText("COIL_101_VEND_JAM")).toBeInTheDocument();
    expect(parsed).toHaveBeenLastCalledWith(STOCKOUT_AUDIT, true);

    const contents = "machine_id,sku_code,sale_date,units_sold,revenue_rm\nVM-04,SKU-ICED-COFFEE,2026-11-24,6,27.00\n";
    const input = screen.getByLabelText("Choose a file");
    const user = userEvent.setup();
    await user.upload(input, new File([contents], "audit.csv", { type: "text/csv" }));
    expect(await screen.findByText("Audit preview")).toBeInTheDocument();
    expect(parsed).toHaveBeenLastCalledWith(expect.objectContaining({ file_format: "csv" }), false);
    expect(JSON.parse(String(fetch.mock.calls[1][1]?.body)).raw_content).toBe(contents);
  });

  it("rejects oversized files and shows a Bahasa Melayu message for rejected or unavailable parsing", async () => {
    const fetch = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(Response.json({}, { status: 422 }))
      .mockResolvedValueOnce(Response.json({}, { status: 501 }));
    const parsed = vi.fn();
    render(<LanguageProvider initialLanguage="ms"><DexUploader onParsed={parsed} /></LanguageProvider>);
    const input = screen.getByLabelText("Pilih fail");
    const user = userEvent.setup();

    await user.upload(input, new File([new Uint8Array(500_001)], "large.dex"));
    expect(screen.getByRole("alert")).toHaveTextContent(/melebihi 500 KB/i);
    expect(fetch).not.toHaveBeenCalled();

    await user.upload(input, new File(["bad audit"], "malformed.dex"));
    expect(await screen.findByRole("alert")).toHaveTextContent(/fail ini tidak dapat dibaca/i);

    await user.click(screen.getByRole("button", { name: /cuba fail contoh.*uitm fskm/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/pembaca fail audit belum tersedia/i);
    expect(parsed).not.toHaveBeenCalled();
  });

  it("turns on the demo fleet at 50% stock and requests a route plan when clicking the 1-click example button (VEN-45)", async () => {
    const fetch = vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json(ROUTE));
    renderFleet();

    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Show me an example (half stock)" }));

    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
    const requestBody = JSON.parse(String(fetch.mock.calls[0][1]?.body)) as {
      stops: unknown[];
      warehouse_stock_by_sku: Record<string, number>;
    };
    expect(requestBody.stops).toHaveLength(20);
    expect(requestBody.warehouse_stock_by_sku["SKU-SPARKLING"]).toBe(36);
    expect(screen.getByRole("checkbox", { name: /Demo: 20 machines in Shah Alam/i })).toBeChecked();
    const wazeLink = await screen.findByRole("link", { name: /open in waze/i });
    expect(wazeLink).toHaveAttribute(
      "href",
      "https://waze.com/ul?ll=3.071900%2C101.489700&navigate=yes",
    );
    expect(wazeLink).toHaveAttribute("target", "_blank");
    expect(wazeLink).toHaveAttribute("rel", "noopener noreferrer");
  });
});
