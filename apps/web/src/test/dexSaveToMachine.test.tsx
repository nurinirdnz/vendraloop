import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DexUploader } from "../features/dex/DexUploader";
import { SAMPLE_AUDITS } from "../features/dex/sampleAudits";
import { LanguageProvider } from "../i18n/LanguageContext";
import type { MachineWithSlots } from "../lib/supabase";
import type { DexIngestResponse } from "../types/api";

const mocks = vi.hoisted(() => ({
  getSupabaseClient: vi.fn(),
  listOwnerMachines: vi.fn(),
}));

vi.mock("../lib/supabase", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/supabase")>()),
  getSupabaseClient: mocks.getSupabaseClient,
  listOwnerMachines: mocks.listOwnerMachines,
}));

const SESSION = { user: { id: "owner-test" }, access_token: "owner-token" };
const OWN_FILE = "ID1*VM-01*MY-OWN-MACHINE\nPA1*101*450*SKU-COFFEE*20\nPA1*102*350*SKU-WATER*20\n";

const PREVIEW: DexIngestResponse = {
  machine_code: "VM-01",
  machine_name: "Library machine",
  file_format: "dex",
  parsed_slots: [
    { selection_code: "101", sku_code: "SKU-COFFEE", price_rm: 4.5, vends_since_reset: 8, estimated_stock: 12 },
    { selection_code: "102", sku_code: "SKU-WATER", price_rm: 3.5, vends_since_reset: 5, estimated_stock: 15 },
  ],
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

function machine(id: string, name: string, code: string, slotCodes: string[]): MachineWithSlots {
  return {
    id,
    machine_code: code,
    name,
    location_name: "UiTM Shah Alam",
    district: "Shah Alam",
    status: "active",
    created_at: "2026-12-01T00:00:00Z",
    stock_checked_at: "2026-12-01T00:00:00Z",
    slots: slotCodes.map((selection_code, index) => ({
      id: `${id}-slot-${index}`,
      machine_id: id,
      selection_code,
      sku_code: `SKU-${index}`,
      product_name: `Item ${index}`,
      category: "chilled_beverage" as const,
      capacity: 20,
      current_stock: 3,
      wholesale_cost_rm: 1,
      retail_price_rm: 3,
      empty_earlier_flag: false,
    })),
  };
}

const OTHER = machine("machine-other", "Office machine", "VM-02", ["A1"]);
const MINE = machine("machine-mine", "Library machine", "VM-01", ["101"]);

/** Sets up the same auth events for an ordinary owner and the shared demo. */
function signIn(email = "owner@test.my"): void {
  const session = { ...SESSION, user: { ...SESSION.user, email } };
  mocks.getSupabaseClient.mockReturnValue({
    auth: {
      onAuthStateChange: (callback: (event: string, value: typeof session) => void) => {
        callback("INITIAL_SESSION", session);
        return { data: { subscription: { unsubscribe: vi.fn() } } };
      },
      getSession: vi.fn().mockResolvedValue({ data: { session }, error: null }),
    },
  });
}

/** Preview requests get PREVIEW; save requests get `saveReply` (a body or a Response). */
function mockApi(saveReply: DexIngestResponse | (() => Response)) {
  return vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, init) => {
    const body = JSON.parse(String(init?.body));
    if (!body.persist) return Response.json(PREVIEW);
    return typeof saveReply === "function" ? saveReply() : Response.json(saveReply);
  });
}

function renderUploader(language: "en" | "ms" = "en") {
  return render(
    <LanguageProvider initialLanguage={language}>
      <DexUploader />
    </LanguageProvider>,
  );
}

async function uploadOwnFile(user: ReturnType<typeof userEvent.setup>, label = "Choose a file") {
  await user.upload(screen.getByLabelText(label), new File([OWN_FILE], "my_machine.dex", { type: "text/plain" }));
}

describe("Save an audit file to my machine", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.listOwnerMachines.mockResolvedValue([OTHER, MINE]);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it("picks the matching machine, shows which slots match, and reports exactly what was saved", async () => {
    signIn();
    const longName = "LibraryMachine".repeat(8);
    mocks.listOwnerMachines.mockResolvedValue([OTHER, { ...MINE, name: longName }]);
    const fetchSpy = mockApi({ ...PREVIEW, persisted: true, slots_updated: 1, unmatched_slot_codes: ["102"] });
    const user = userEvent.setup();
    renderUploader();

    await uploadOwnFile(user);
    const select = await screen.findByLabelText("Which machine is this file for?");
    expect(select).toHaveValue("machine-mine");
    expect(screen.getByText("1 of 2 slots in this file match this machine.")).toBeInTheDocument();
    expect(screen.getByText("Not on this machine: 102")).toBeInTheDocument();
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/The preview shows problems found in the file\./)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "View recorded problems in Machines" })).toHaveAttribute("href", "/machines");

    await user.click(screen.getByRole("button", { name: "Save to this machine" }));

    const stockResult = await screen.findByText(`Stock updated for 1 slot on ${longName}.`);
    expect(stockResult).toHaveClass("wrap-anywhere");
    expect(stockResult.closest('[role="status"]')).not.toHaveTextContent(/problems? recorded/i);
    expect(screen.getByText("Not updated, because this machine does not have them: 102")).toBeInTheDocument();
    expect(screen.getByText("Warm fridge")).toBeInTheDocument();
    expect(screen.queryByText("1 machine problem recorded.")).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "View recorded problems in Machines" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "See it in Machines" })).toHaveAttribute("href", "/machines");

    const [, init] = fetchSpy.mock.calls[1];
    expect(JSON.parse(String(init?.body))).toEqual({
      filename: "my_machine.dex",
      raw_content: OWN_FILE,
      machine_id: "machine-mine",
      persist: true,
    });
    expect(new Headers(init?.headers).get("Authorization")).toBe("Bearer owner-token");
    expect(screen.queryByRole("button", { name: "Save to this machine" })).not.toBeInTheDocument();
  });

  it("shows the match for another machine when the owner changes the choice", async () => {
    signIn();
    mockApi({ ...PREVIEW, persisted: true, slots_updated: 0, unmatched_slot_codes: ["101", "102"] });
    const user = userEvent.setup();
    renderUploader();

    await uploadOwnFile(user);
    await user.selectOptions(await screen.findByLabelText("Which machine is this file for?"), "machine-other");
    expect(screen.getByText("0 of 2 slots in this file match this machine.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Save to this machine" }));
    expect(
      await screen.findByText("No slots in this file match Office machine, so no stock was changed."),
    ).toBeInTheDocument();
  });

  it("does not claim stock was updated when the server could not apply the counts", async () => {
    signIn();
    mockApi({ ...PREVIEW, persisted: true, slots_updated: null, unmatched_slot_codes: [] });
    const user = userEvent.setup();
    renderUploader();

    await uploadOwnFile(user);
    await user.click(await screen.findByRole("button", { name: "Save to this machine" }));
    expect(
      await screen.findByText("The file is saved, but the stock could not be updated. Please check the stock in Machines."),
    ).toBeInTheDocument();
  });

  it("shows the server's message when the machine is not the owner's", async () => {
    signIn();
    mockApi(() => Response.json({
      error: {
        code: "MACHINE_NOT_OWNED",
        message: "Choose one of your own machines to save this file.",
        message_ms: "Pilih salah satu mesin anda sendiri untuk menyimpan fail ini.",
      },
    }, { status: 422 }));
    const user = userEvent.setup();
    renderUploader();

    await uploadOwnFile(user);
    await user.click(await screen.findByRole("button", { name: "Save to this machine" }));
    expect(await screen.findByText("Choose one of your own machines to save this file.")).toBeInTheDocument();
    expect(screen.queryByText("Saved")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save to this machine" })).toBeEnabled();
  });

  it("hides the sample buttons from a signed-in owner and keeps a sample file preview only", async () => {
    signIn();
    const fetchSpy = mockApi(PREVIEW);
    const user = userEvent.setup();
    renderUploader();

    expect(screen.queryByRole("button", { name: /Try a sample file/ })).not.toBeInTheDocument();
    // A downloaded copy of a sample file is still recognised and never saved.
    const sample = SAMPLE_AUDITS[0];
    await user.upload(screen.getByLabelText("Choose a file"), new File([sample.content], sample.filename, { type: "text/plain" }));
    expect(
      await screen.findByText("Sample files are for preview only. They are not saved to your account."),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText("Which machine is this file for?")).not.toBeInTheDocument();
    expect(mocks.listOwnerMachines).not.toHaveBeenCalled();
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it.each(["sample", "uploaded"] as const)("allows the demo to review a %s file without saving it", async (source) => {
    vi.stubEnv("VITE_DEMO_EMAIL", "demo@vendraloop.test");
    vi.stubEnv("VITE_DEMO_PASSWORD", "demo-password");
    signIn("demo@vendraloop.test");
    const fetchSpy = mockApi(PREVIEW);
    const user = userEvent.setup();
    renderUploader();
    if (source === "sample") {
      await user.click(screen.getByRole("button", { name: /try a sample file.*uitm fskm/i }));
    } else {
      await uploadOwnFile(user);
    }

    const select = await screen.findByLabelText("Which machine is this file for?");
    expect(select).toHaveValue("machine-mine");
    expect(screen.getByText("1 of 2 slots in this file match this machine.")).toBeInTheDocument();
    await user.selectOptions(select, "machine-other");
    expect(screen.getByText("0 of 2 slots in this file match this machine.")).toBeInTheDocument();
    expect(screen.getAllByText(/Saving is off in the demo account/)).toHaveLength(1);
    expect(screen.queryByText("Sample files are for preview only. They are not saved to your account.")).not.toBeInTheDocument();
    expect(screen.queryByText("Save this file to your machine")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Save to this machine" })).not.toBeInTheDocument();
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(JSON.parse(String(fetchSpy.mock.calls[0][1]?.body))).toMatchObject({ persist: false });
  });

  it("points an owner with no machines to Machines", async () => {
    signIn();
    mocks.listOwnerMachines.mockResolvedValue([]);
    mockApi(PREVIEW);
    const user = userEvent.setup();
    renderUploader();
    await uploadOwnFile(user);
    expect(await screen.findByText(/Add your machine first, then save this file to it\./)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Go to Machines" })).toHaveAttribute("href", "/machines");
  });

  it("explains detected problems and confirms only the stock result in Bahasa Melayu", async () => {
    signIn();
    mockApi({ ...PREVIEW, persisted: true, slots_updated: 1, unmatched_slot_codes: [] });
    const user = userEvent.setup();
    renderUploader("ms");

    await uploadOwnFile(user, "Pilih fail");
    await waitFor(() => expect(screen.getByLabelText("Fail ini untuk mesin yang mana?")).toBeInTheDocument());
    expect(screen.getByText(/Pratonton menunjukkan masalah yang dikesan dalam fail\./)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Lihat masalah yang direkodkan di Mesin" })).toHaveAttribute("href", "/machines");
    await user.click(screen.getByRole("button", { name: "Simpan ke mesin ini" }));
    const stockResult = await screen.findByText("Stok dikemas kini untuk 1 slot pada Library machine.");
    expect(stockResult.closest('[role="status"]')).not.toHaveTextContent(/masalah.*direkodkan/i);
    expect(screen.getByText("Peti tidak sejuk")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Lihat di Mesin" })).toHaveAttribute("href", "/machines");
  });
});
