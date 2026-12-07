import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LanguageProvider, type LanguageCode } from "../i18n/LanguageContext";
import { FleetPage } from "../pages/FleetPage";

const mocks = vi.hoisted(() => ({
  getSupabaseClient: vi.fn(),
  fetchApprovalInbox: vi.fn(),
  listOwnerMachines: vi.fn(),
  planMachines: vi.fn(),
  issues: [] as { machine_id: string; issue_type: string; severity: string }[],
  reports: [] as { machine_id: string; category: string }[],
}));

vi.mock("../lib/supabase", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/supabase")>()),
  getSupabaseClient: mocks.getSupabaseClient,
  listOwnerMachines: mocks.listOwnerMachines,
}));
vi.mock("../features/approvals/approvalData", () => ({ fetchApprovalInbox: mocks.fetchApprovalInbox }));
vi.mock("../features/decision/loadMachinePlans", () => ({ planMachines: mocks.planMachines }));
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

function signIn(email = SESSION.user.email): void {
  const session = { ...SESSION, user: { ...SESSION.user, email } };
  mocks.getSupabaseClient.mockReturnValue({
    auth: {
      onAuthStateChange: (callback: (event: string, value: typeof SESSION) => void) => {
        callback("INITIAL_SESSION", session);
        return { data: { subscription: { unsubscribe: vi.fn() } } };
      },
      getSession: vi.fn().mockResolvedValue({ data: { session }, error: null }),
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

/** Uses synthetic reads to represent a DEX save replacing a stock gap with a cooling alert. */
function mockAuditSave(persisted: boolean) {
  return vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, init) => {
    const requested = JSON.parse(String(init?.body)) as { persist: boolean };
    if (requested.persist && persisted) {
      mocks.listOwnerMachines.mockResolvedValue([
        machine("m-low", "VM-02", "Hostel", 3.0651, 101.5034, [slot("A1", "Milo", 10)]),
      ]);
      mocks.issues = [{ machine_id: "m-low", issue_type: "cooling", severity: "warning" }];
      mocks.fetchApprovalInbox.mockResolvedValue({
        pending: [], autoApproved: [], audit: [{
          id: "audit-test", actor: "dex_ingest", event_type: "dex_audit_ingested",
          created_at: "2026-12-06T01:00:00Z",
        }],
      });
    }
    return Response.json({
      machine_code: "VM-02", machine_name: "Hostel", file_format: "dex",
      parsed_slots: [], detected_faults: [], warnings: [],
      persisted: requested.persist && persisted, slots_updated: requested.persist && persisted ? 1 : null,
    });
  });
}

/** Opens a synthetic file through the actual picker and waits for machine matching. */
async function previewAudit(user: ReturnType<typeof userEvent.setup>) {
  await user.upload(screen.getByLabelText("Choose a file"), new File(["fixture"], "stock.dex"));
  return screen.findByLabelText("Which machine is this file for?");
}

describe("Fleet page access and today's route", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.issues = [];
    mocks.reports = [];
    mocks.fetchApprovalInbox.mockResolvedValue({ pending: [], autoApproved: [], audit: [] });
    // By default the restock plan is unavailable, so the route fills Low/Empty slots to full.
    mocks.planMachines.mockRejectedValue(new Error("plan server offline"));
    mocks.listOwnerMachines.mockResolvedValue([
      machine("m-full", "VM-01", "Library", 3.0697, 101.5037, [slot("A1", "Milo", 9)]),
      machine("m-low", "VM-02", "Hostel", 3.0651, 101.5034, [slot("A1", "Milo", 2), slot("A2", "Water", 8)]),
      machine("m-broken", "VM-03", "Hospital", 3.0719, 101.4897, [slot("A1", "Coffee", 10)]),
      machine("m-nopin", "VM-04", "Mall", null, null, [slot("A1", "Chips", 0)]),
    ]);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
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
    expect(stops[1]).toHaveTextContent("could not load, so this fills each low or empty slot to full");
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

  it("brings the same amounts as the Restock list when the restock plan loads", async () => {
    signIn();
    const decision = (sku: string, qty: number) => ({ sku_code: sku, recommended_restock_qty: qty });
    mocks.planMachines.mockImplementation(async (ownerId: string, machines: { id: string }[]) => {
      expect(ownerId).toBe("owner-test");
      // Planned from the machines already on screen (no second machine list read).
      expect(machines.map((machine) => machine.id)).toContain("m-low");
      return {
        failedMachines: [],
        visits: [
          { machine: { id: "m-low" }, plan: { slot_decisions: [decision("SKU-A1", 3), decision("SKU-A2", 1)] }, issues: [] },
          { machine: { id: "m-full" }, plan: { slot_decisions: [decision("SKU-A1", 0)] }, issues: [] },
        ],
      };
    });
    renderFleet();

    const route = (await screen.findByRole("heading", { name: "Today's route" })).parentElement as HTMLElement;
    const stops = await within(route).findAllByRole("listitem");
    const hostel = stops.find((stop) => stop.textContent?.includes("Hostel · VM-02"));
    // The plan's amounts (Milo 3, Water 1), not "fill to full" (Milo 8).
    expect(hostel).toHaveTextContent("Bring: Milo × 3, Water × 1");
    expect(hostel).not.toHaveTextContent("fills each low or empty slot to full");
    expect(within(route).getByText(/Amounts to bring are the same as your Restock list\./)).toBeInTheDocument();
    expect(mocks.listOwnerMachines).toHaveBeenCalledTimes(1);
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

  it("wraps long stop names and gives keyboard users a named Waze link for each stop", async () => {
    signIn();
    const firstName = "LibraryMachine".repeat(8);
    mocks.listOwnerMachines.mockResolvedValue([
      machine("m1", "VM-01", firstName, 3.0697, 101.5037, [slot("A1", "Water", 0)]),
      machine("m2", "VM-02", "Hostel", 3.0811, 101.5222, [slot("A1", "Milo", 2)]),
    ]);
    renderFleet();

    const first = await screen.findByRole("link", { name: `Open in Waze — ${firstName}` });
    expect(within(first.closest("li")!).getByText(`${firstName} · VM-01`)).toHaveClass("wrap-anywhere");
    first.focus();
    await userEvent.setup().tab();
    expect(screen.getByRole("link", { name: "Open in Waze — Hostel" })).toHaveFocus();
  });

  it("asks for a pin when the only machine needing a visit is outside the route", async () => {
    signIn();
    mocks.listOwnerMachines.mockResolvedValue([
      machine("m-low", "VM-02", "Hostel", null, null, [slot("A1", "Milo", 0)]),
    ]);
    renderFleet();

    expect(await screen.findByText(/not on the map yet: 1\./)).toBeInTheDocument();
    expect(screen.queryByText(/No machines need a visit/)).not.toBeInTheDocument();
  });

  it("refreshes stock, route problems and returned audit rows after one confirmed save", async () => {
    signIn();
    const fetch = mockAuditSave(true);
    const user = userEvent.setup();
    renderFleet();
    const route = (await screen.findByRole("heading", { name: "Today's route" })).parentElement as HTMLElement;
    expect(await within(route).findByText(/Milo × 8/)).toBeInTheDocument();
    await previewAudit(user);
    const machineReads = mocks.listOwnerMachines.mock.calls.length;
    const auditReads = mocks.fetchApprovalInbox.mock.calls.length;
    await user.click(screen.getByRole("button", { name: "Save to this machine" }));

    expect(await screen.findByText("Stock updated for 1 slot on Hostel.")).toBeInTheDocument();
    expect(await within(route).findByText(/Warm fridge/)).toBeInTheDocument();
    expect(within(route).queryByText(/Milo × 8/)).not.toBeInTheDocument();
    expect(await screen.findByRole("table", { name: "Audit trail" })).toHaveTextContent("Audit file upload");
    expect(mocks.listOwnerMachines).toHaveBeenCalledTimes(machineReads + 1);
    expect(mocks.fetchApprovalInbox).toHaveBeenCalledTimes(auditReads + 1);
    expect(fetch.mock.calls.map(([, init]) => JSON.parse(String(init?.body)).persist)).toEqual([false, true]);
  });

  it("leaves Fleet reads and history alone when persistence is not confirmed", async () => {
    signIn();
    const fetch = mockAuditSave(false);
    const user = userEvent.setup();
    renderFleet();
    await previewAudit(user);
    const machineReads = mocks.listOwnerMachines.mock.calls.length;
    const auditReads = mocks.fetchApprovalInbox.mock.calls.length;
    await user.click(screen.getByRole("button", { name: "Save to this machine" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/couldn't save this file/i);
    expect(screen.queryByRole("table", { name: "Audit trail" })).not.toBeInTheDocument();
    expect(mocks.listOwnerMachines).toHaveBeenCalledTimes(machineReads);
    expect(mocks.fetchApprovalInbox).toHaveBeenCalledTimes(auditReads);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("lets the shared demo preview a file without creating audit records or refreshing Fleet", async () => {
    const email = "demo@vendraloop.test";
    vi.stubEnv("VITE_DEMO_EMAIL", email);
    vi.stubEnv("VITE_DEMO_PASSWORD", "synthetic-preview");
    signIn(email);
    const fetch = mockAuditSave(false);
    renderFleet();
    const user = userEvent.setup();
    expect(await previewAudit(user)).toHaveValue("m-low");
    expect(screen.queryByRole("button", { name: "Save to this machine" })).not.toBeInTheDocument();
    expect(screen.queryByRole("table", { name: "Audit trail" })).not.toBeInTheDocument();
    expect(mocks.listOwnerMachines).toHaveBeenCalledTimes(2);
    expect(mocks.fetchApprovalInbox).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls.map(([, init]) => JSON.parse(String(init?.body)).persist)).toEqual([false]);
  });
});
