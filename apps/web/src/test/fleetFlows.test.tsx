import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DexUploader } from "../features/dex/DexUploader";
import { SAMPLE_AUDITS } from "../features/dex/sampleAudits";
import { LanguageProvider, type LanguageCode } from "../i18n/LanguageContext";
import type { DexIngestResponse } from "../types/api";

const DEMO_EMAIL = "demo@vendraloop.test";

/** The uploader is used on the signed-in Fleet page; tests pick which account is signed in. */
const auth = vi.hoisted(() => ({ user: { id: "owner-test", email: "owner@test.my" } as { id: string; email: string } }));
vi.mock("../features/auth/useAuth", () => ({
  useAuth: () => ({ isConfigured: true, isLoading: false, user: auth.user }),
}));
// The "save to my machine" part has its own tests (dexSaveToMachine.test.tsx).
vi.mock("../features/dex/SaveAuditToMachine", () => ({
  SaveAuditToMachine: () => <p>Save to my machine</p>,
}));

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

function renderUploader(language: LanguageCode = "en") {
  return render(<LanguageProvider initialLanguage={language}><DexUploader /></LanguageProvider>);
}

function useDemoAccount(): void {
  vi.stubEnv("VITE_DEMO_EMAIL", DEMO_EMAIL);
  vi.stubEnv("VITE_DEMO_PASSWORD", "demo-password");
  auth.user = { id: "demo-owner", email: DEMO_EMAIL };
}

describe("VEN-23 machine audits", () => {
  beforeEach(() => {
    auth.user = { id: "owner-test", email: "owner@test.my" };
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it("offers both sample files on the demo account and lets them be saved to its matching machines", async () => {
    useDemoAccount();
    const uploadBodies: { filename: string; raw_content: string; persist: boolean }[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, init) => {
      const body = JSON.parse(String(init?.body)) as (typeof uploadBodies)[number];
      uploadBodies.push(body);
      return Response.json(body.filename === SAMPLE_AUDITS[0].filename ? STOCKOUT_AUDIT : COOLING_AUDIT);
    });
    const user = userEvent.setup();
    renderUploader();

    const stockout = screen.getByRole("button", { name: /try a sample file.*uitm fskm/i });
    expect(stockout).toHaveAttribute("data-sample", "true");
    await user.click(stockout);
    expect(await screen.findByText("COIL_101_VEND_JAM")).toBeInTheDocument();
    expect(screen.getByText("Save to my machine")).toBeInTheDocument();

    const cooling = screen.getByRole("button", { name: /try a sample file.*hospital shah alam/i });
    cooling.focus();
    await user.keyboard("{Enter}");
    expect(await screen.findByText("COMPRESSOR_TEMP_DRIFT")).toBeInTheDocument();
    expect(screen.getByText(/stock: 9 · price:/i)).toHaveTextContent(/3\.50/);
    expect(screen.getAllByText("1x RELAY-C12").length).toBeGreaterThan(0);
    expect(uploadBodies).toEqual(SAMPLE_AUDITS.map((file) => ({
      filename: file.filename,
      raw_content: file.content,
      persist: false,
    })));
  });

  it("hides the sample files from a normal owner and keeps a dropped copy of one as preview only", async () => {
    const fetch = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(Response.json(STOCKOUT_AUDIT))
      .mockResolvedValueOnce(Response.json({ ...STOCKOUT_AUDIT, file_format: "csv", detected_faults: [] }));
    renderUploader();
    expect(screen.queryByText("Simulated sample files")).not.toBeInTheDocument();
    const dropZone = screen.getByText(/or drop one/i).closest("[data-dragging]");
    if (!dropZone) throw new Error("Missing file drop zone");

    const windowsSample = SAMPLE_AUDITS[0].content.replace(/\r?\n/g, "\r\n");
    fireEvent.drop(dropZone, { dataTransfer: { files: [new File([windowsSample], "audit.txt")] } });
    expect(await screen.findByText("COIL_101_VEND_JAM")).toBeInTheDocument();
    expect(screen.getByText("Sample files are for preview only. They are not saved to your account.")).toBeInTheDocument();
    expect(screen.queryByText("Save to my machine")).not.toBeInTheDocument();

    const contents = "machine_id,sku_code,sale_date,units_sold,revenue_rm\nVM-04,SKU-ICED-COFFEE,2026-11-24,6,27.00\n";
    const user = userEvent.setup();
    await user.upload(screen.getByLabelText("Choose a file"), new File([contents], "audit.csv", { type: "text/csv" }));
    expect(await screen.findByText("Audit preview")).toBeInTheDocument();
    expect(screen.getByText("Save to my machine")).toBeInTheDocument();
    expect(JSON.parse(String(fetch.mock.calls[1][1]?.body)).raw_content).toBe(contents);
  });

  it("rejects oversized files and shows a Bahasa Melayu message for rejected or unavailable parsing", async () => {
    const fetch = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(Response.json({}, { status: 422 }))
      .mockResolvedValueOnce(Response.json({}, { status: 501 }));
    renderUploader("ms");
    const input = screen.getByLabelText("Pilih fail");
    const user = userEvent.setup();

    await user.upload(input, new File([new Uint8Array(500_001)], "large.dex"));
    expect(screen.getByRole("alert")).toHaveTextContent(/melebihi 500 KB/i);
    expect(fetch).not.toHaveBeenCalled();

    await user.upload(input, new File(["bad audit"], "malformed.dex"));
    expect(await screen.findByRole("alert")).toHaveTextContent(/fail ini tidak dapat dibaca/i);

    await user.upload(input, new File(["another audit"], "later.dex"));
    expect(await screen.findByRole("alert")).toHaveTextContent(/pembaca fail audit belum tersedia/i);
  });
});
