import { render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LanguageProvider, type LanguageCode } from "../i18n/LanguageContext";
import { FleetPage } from "../pages/FleetPage";

const mocks = vi.hoisted(() => ({
  getSupabaseClient: vi.fn(),
  fetchApprovalInbox: vi.fn(),
  listOwnerMachines: vi.fn(),
  issues: [] as { machine_id: string; issue_type: string; severity: string }[],
  reports: [] as { machine_id: string; category: string }[],
}));

vi.mock("../lib/supabase", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/supabase")>()),
  getSupabaseClient: mocks.getSupabaseClient,
  listOwnerMachines: mocks.listOwnerMachines,
}));
vi.mock("../features/approvals/approvalData", () => ({ fetchApprovalInbox: mocks.fetchApprovalInbox }));
vi.mock("../features/fleet/OwnerMachinesMap", () => ({ OwnerMachinesMap: () => <div aria-label="Own machines map" /> }));

const SESSION = { user: { id: "owner-test", email: "owner@test.my" }, access_token: "test-token" };

/** Answers `from(table).select().neq().returns()` with the open problems for the route. */
function fromTable(table: string) {
  const rows = table === "health_issues" ? mocks.issues : table === "customer_reports" ? mocks.reports : [];
  const chain = {
    select: () => chain,
    neq: () => chain,
    returns: () => Promise.resolve({ data: rows, error: null }),
  };
  return chain;
}

function signIn(): void {
  mocks.getSupabaseClient.mockReturnValue({
    auth: {
      onAuthStateChange: (callback: (event: string, value: typeof SESSION) => void) => {
        callback("INITIAL_SESSION", SESSION);
        return { data: { subscription: { unsubscribe: vi.fn() } } };
      },
      getSession: vi.fn().mockResolvedValue({ data: { session: SESSION }, error: null }),
    },
    from: fromTable,
  });
}

function slot(id: string, product: string, stock: number, capacity = 10) {
  return {
    id, machine_id: "x", selection_code: id, sku_code: `SKU-${id}`, product_name: product, category: "drink",
    capacity, current_stock: stock, wholesale_cost_rm: 1, retail_price_rm: 2, empty_earlier_flag: false,
  };
}

function machine(id: string, code: string, name: string, lat: number | null, lng: number | null, slots: ReturnType<typeof slot>[]) {
  return {
    id, machine_code: code, name, location_name: `${name} hall`, district: "Shah Alam", status: "active",
    created_at: "2026-12-01T00:00:00Z", stock_checked_at: "2026-12-01T00:00:00Z", lat, lng, slots,
  };
}

function renderFleet(language: LanguageCode = "en") {
  return render(
    <MemoryRouter>
      <LanguageProvider initialLanguage={language}>
        <FleetPage />
      </LanguageProvider>
    </MemoryRouter>,
  );
}

describe("Fleet page access and today's route", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.issues = [];
    mocks.reports = [];
    mocks.fetchApprovalInbox.mockResolvedValue({ pending: [], autoApproved: [], audit: [] });
    mocks.listOwnerMachines.mockResolvedValue([
      machine("m-full", "VM-01", "Library", 3.0697, 101.5037, [slot("A1", "Milo", 9)]),
      machine("m-low", "VM-02", "Hostel", 3.0651, 101.5034, [slot("A1", "Milo", 2), slot("A2", "Water", 8)]),
      machine("m-broken", "VM-03", "Hospital", 3.0719, 101.4897, [slot("A1", "Coffee", 10)]),
      machine("m-nopin", "VM-04", "Mall", null, null, [slot("A1", "Chips", 0)]),
    ]);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("asks a guest to sign in and shows no machines, map, files or trips", async () => {
    mocks.getSupabaseClient.mockReturnValue(null);
    renderFleet();

    expect(screen.getByText("Sign in to see your fleet")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Go to sign in" })).toHaveAttribute("href", "/login");
    expect(screen.queryByLabelText("Own machines map")).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Save a machine file (optional)" })).not.toBeInTheDocument();
    expect(mocks.listOwnerMachines).not.toHaveBeenCalled();
    expect(mocks.fetchApprovalInbox).not.toHaveBeenCalled();
  });

  it("plans today's route from the owner's own stock and open problems, most urgent first", async () => {
    signIn();
    mocks.issues = [{ machine_id: "m-broken", issue_type: "cooling", severity: "critical" }];
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    renderFleet();

    expect(await screen.findByLabelText("Own machines map")).toBeInTheDocument();
    const mapCard = (await screen.findByRole("heading", { name: "Your machines on the map" })).closest("section");
    const route = (await screen.findByRole("heading", { name: "Today's route" })).parentElement as HTMLElement;
    expect(mapCard).toHaveAttribute("data-reveal", "");
    expect(route).toHaveAttribute("data-reveal", "");
    expect(route.parentElement).toHaveAttribute("data-reveal-group", "");
    expect(mapCard?.parentElement).toBe(route.parentElement);
    const stops = await within(route).findAllByRole("listitem");
    expect(stops).toHaveLength(2);
    // Urgent cooling problem first, then the nearest machine with a Low slot. The full machine is left out.
    expect(stops[0]).toHaveTextContent("Hospital · VM-03");
    expect(stops[0]).toHaveTextContent("Start here: most urgent");
    expect(stops[0]).toHaveTextContent("Fix: Warm fridge");
    expect(stops[1]).toHaveTextContent("Hostel · VM-02");
    expect(stops[1]).toHaveTextContent("Bring: Milo × 8");
    expect(stops[1]).not.toHaveTextContent("Water");
    expect(within(stops[1]).getByRole("link", { name: /Open in Waze/ })).toHaveAttribute("href", expect.stringContaining("waze.com"));
    expect(within(route).getByText(/^2 stops · about [\d.]+ km between machines$/)).toBeInTheDocument();
    // The sold-out machine has no pin, so it is counted, not placed.
    expect(within(route).getByText(/not on the map yet: 1\./)).toBeInTheDocument();

    const upload = screen.getByRole("region", { name: "Save a machine file (optional)" });
    const approvals = screen.getByRole("region", { name: "Review and approve trips" });
    expect(within(upload).getAllByRole("heading", { level: 2 })).toHaveLength(1);
    expect(within(approvals).getAllByRole("heading", { level: 2 })).toHaveLength(1);
    expect(approvals.querySelector("#approval-inbox")).toBeInTheDocument();
    expect(screen.queryByText("Simulated sample files")).not.toBeInTheDocument();
    await waitFor(() => expect(mocks.fetchApprovalInbox).toHaveBeenCalled());
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("says so when no machine needs a visit, in Bahasa Melayu", async () => {
    signIn();
    mocks.listOwnerMachines.mockResolvedValue([
      machine("m-full", "VM-01", "Library", 3.0697, 101.5037, [slot("A1", "Milo", 9)]),
    ]);
    renderFleet("ms");

    expect(await screen.findByRole("heading", { name: "Laluan hari ini" })).toBeInTheDocument();
    expect(await screen.findByText(/Tiada mesin yang perlu dilawati sekarang\./)).toBeInTheDocument();
  });
});
