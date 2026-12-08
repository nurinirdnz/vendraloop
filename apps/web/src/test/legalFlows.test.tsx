import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactElement } from "react";
import {
  LEGAL_EMAIL,
  PRIVACY_PATH,
  PRIVACY_VERSION,
  TERMS_PATH,
  TERMS_VERSION,
  TRAINING_VERSION,
} from "../features/legal/documents";
import { LegalAccess } from "../features/legal/LegalAccess";
import { LegalDocumentPage } from "../features/legal/LegalDocumentPage";
import { TrainingPreferences } from "../features/legal/TrainingPreferences";
import type { LegalStatus } from "../features/legal/legalApi";
import { LanguageProvider } from "../i18n/LanguageContext";

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
  signOut: vi.fn(),
  effectiveDate: null as string | null,
}));

vi.mock("../lib/supabase", () => ({
  getSupabaseClient: () => ({ rpc: mocks.rpc, auth: { signOut: mocks.signOut } }),
}));

vi.mock("../features/legal/documents", async (importOriginal) => ({
  ...await importOriginal<typeof import("../features/legal/documents")>(),
  get LEGAL_EFFECTIVE_DATE() { return mocks.effectiveDate; },
}));

const CURRENT: LegalStatus = {
  terms_version: TERMS_VERSION,
  privacy_version: PRIVACY_VERSION,
  training_version: TRAINING_VERSION,
  accepted_at: null,
  is_demo: false,
  training_allowed: false,
};
const RECEIPT = { ...CURRENT, accepted_at: "2026-12-07T08:12:00Z" };

function renderLegal(ui: ReactElement): void {
  render(<LanguageProvider><MemoryRouter>{ui}</MemoryRouter></LanguageProvider>);
}

beforeEach(() => {
  mocks.rpc.mockReset().mockResolvedValue({ data: CURRENT, error: null });
  mocks.signOut.mockReset().mockResolvedValue({ error: null });
  mocks.effectiveDate = null;
});

describe("current legal acceptance", () => {
  it("shows only a loading card, not the dialog, while checking an owner who already accepted", async () => {
    let resolveStatus: (value: { data: LegalStatus; error: null }) => void = () => undefined;
    mocks.rpc.mockReturnValueOnce(new Promise((resolve) => { resolveStatus = resolve; }));

    renderLegal(<LegalAccess><h2>Owner screen</h2></LegalAccess>);
    expect(screen.getByRole("status")).toHaveTextContent("Checking your acceptance");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    resolveStatus({ data: RECEIPT, error: null });
    expect(await screen.findByText("Owner screen")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("keeps account screens unmounted until Supabase confirms the displayed version", async () => {
    const user = userEvent.setup();
    mocks.rpc
      .mockResolvedValueOnce({ data: CURRENT, error: null })
      .mockResolvedValueOnce({ data: null, error: { message: "offline" } })
      .mockResolvedValueOnce({ data: RECEIPT, error: null });

    renderLegal(<LegalAccess><h2>Owner screen</h2></LegalAccess>);
    const modal = await screen.findByRole("dialog", { name: "Updated Terms of Use and Privacy Policy" });
    const go = await within(modal).findByRole("button", { name: "Agree and continue" });
    expect(within(modal).getByRole("heading")).toHaveFocus();
    await user.keyboard("{Escape}");
    expect(modal).toHaveAttribute("open");
    expect(go).toBeDisabled();
    expect(screen.queryByText("Owner screen")).not.toBeInTheDocument();
    expect(within(modal).getByRole("link", { name: "Terms of Use" }))
      .toHaveAttribute("href", TERMS_PATH);
    expect(within(modal).getByRole("link", { name: "Privacy Policy" }))
      .toHaveAttribute("target", "_blank");
    expect(within(modal).getByText(/To make a privacy request, email/)).toBeInTheDocument();
    expect(within(modal).getByRole("link", { name: LEGAL_EMAIL }))
      .toHaveAttribute("href", `mailto:${LEGAL_EMAIL}`);

    await user.click(within(modal).getByRole("checkbox", { name: /agree to the terms/i }));
    await user.click(go);
    expect(await screen.findByRole("alert")).toHaveTextContent("Your acceptance could not be saved");
    expect(screen.queryByText("Owner screen")).not.toBeInTheDocument();
    await user.click(go);
    expect(await screen.findByRole("heading", { name: "Owner screen" })).toBeInTheDocument();
    expect(mocks.rpc).toHaveBeenLastCalledWith("accept_legal_documents", {
      p_terms_version: TERMS_VERSION, p_privacy_version: PRIVACY_VERSION,
    });
  });

  it("allows sign out with no acceptance and blocks stale documents", async () => {
    const user = userEvent.setup();
    mocks.rpc.mockResolvedValue({ data: { ...CURRENT, terms_version: "future" }, error: null });
    renderLegal(<LegalAccess><h2>Owner screen</h2></LegalAccess>);
    expect(await screen.findByRole("alert")).toHaveTextContent("The legal documents have changed");
    expect(screen.queryByRole("button", { name: "Agree and continue" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Sign out" }));
    expect(mocks.signOut).toHaveBeenCalledWith({ scope: "local" });
    expect(mocks.rpc).toHaveBeenCalledTimes(1);
  });

  it("keeps the shared sample view usable without granting training consent", async () => {
    mocks.rpc.mockResolvedValue({ data: { ...CURRENT, is_demo: true }, error: null });
    renderLegal(<LegalAccess><h2>Sample view</h2><TrainingPreferences /></LegalAccess>);
    expect(await screen.findByRole("heading", { name: "Sample view" })).toBeInTheDocument();
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
  });
});

describe("optional training and public copy", () => {
  it("lets an accepted owner decline, opt in and withdraw without blocking the service", async () => {
    const user = userEvent.setup();
    mocks.rpc
      .mockResolvedValueOnce({ data: RECEIPT, error: null })
      .mockResolvedValueOnce({ data: { ...RECEIPT, training_allowed: true }, error: null })
      .mockResolvedValueOnce({ data: RECEIPT, error: null });
    renderLegal(<LegalAccess><h2>Owner screen</h2><TrainingPreferences /></LegalAccess>);

    expect(await screen.findByRole("heading", { name: "Owner screen" })).toBeInTheDocument();
    const choice = screen.getByRole("checkbox", { name: /allow my stock and sales/i });
    const save = screen.getByRole("button", { name: "Save training choice" });
    expect(choice).not.toBeChecked();
    expect(save).toBeDisabled();
    await user.click(choice);
    await user.click(save);
    expect(await screen.findByRole("status")).toHaveTextContent("Training choice saved");
    await user.click(choice);
    await user.click(save);
    expect(await screen.findByRole("status")).toHaveTextContent("Training choice saved");
    expect(mocks.rpc).toHaveBeenNthCalledWith(2, "set_model_training_preference", {
      p_version: TRAINING_VERSION, p_allowed: true,
    });
    expect(mocks.rpc).toHaveBeenNthCalledWith(3, "set_model_training_preference", {
      p_version: TRAINING_VERSION, p_allowed: false,
    });
    expect(screen.getByRole("heading", { name: "Owner screen" })).toBeInTheDocument();
  });

  it("renders the privacy policy and a single bilingual footer without a session", async () => {
    const user = userEvent.setup();
    renderLegal(<LegalDocumentPage document="privacy" />);
    expect(screen.getByRole("heading", { name: "Privacy Policy" })).toBeInTheDocument();
    expect(screen.getByText(/Draft · Effective date pending production release/)).toBeInTheDocument();
    const controller = screen.getByText(/The data controller for VendraLoop is Team 6bytestech, a university hackathon project\./);
    expect(controller).toHaveTextContent(`our monitored inbox at ${LEGAL_EMAIL}`);
    expect(screen.getByRole("heading", { name: "Customer reports from QR stickers" })).toBeInTheDocument();
    const footer = screen.getByRole("contentinfo");
    expect(within(footer).getByRole("link", { name: "Privacy Policy" })).toHaveAttribute("href", PRIVACY_PATH);
    expect(within(footer).getByRole("link", { name: LEGAL_EMAIL }))
      .toHaveAttribute("href", `mailto:${LEGAL_EMAIL}`);

    await user.click(screen.getByRole("button", { name: "Bahasa Melayu" }));
    expect(screen.getByRole("heading", { name: "Dasar Privasi" })).toBeInTheDocument();
    expect(screen.getByText(/Draf · Tarikh kuat kuasa menunggu pelancaran rasmi/)).toBeInTheDocument();
    const bmController = screen.getByText(/Pengawal data VendraLoop ialah Pasukan 6bytestech, sebuah projek hackathon universiti\./);
    expect(bmController).toHaveTextContent(`E-mel ${LEGAL_EMAIL}`);
    expect(bmController).toHaveTextContent("Peti masuk ini dipantau.");
    expect(within(footer).getByText(/Hak Cipta © 2026 VendraLoop/)).toBeInTheDocument();
    expect(within(footer).getByRole("link", { name: "Terma Penggunaan" })).toHaveAttribute("href", TERMS_PATH);
    expect(document.documentElement.lang).toBe("ms");
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("opens a public Terms link in the language supplied by the review form", async () => {
    const user = userEvent.setup();
    render(
      <LanguageProvider>
        <MemoryRouter initialEntries={[`${TERMS_PATH}?lang=ms`]}>
          <Routes><Route path={TERMS_PATH} element={<LegalDocumentPage document="terms" />} /></Routes>
        </MemoryRouter>
      </LanguageProvider>,
    );
    expect(await screen.findByRole("heading", { name: "Terma Penggunaan", level: 1 })).toBeInTheDocument();
    expect(screen.getByText(/Draf · Tarikh kuat kuasa menunggu pelancaran rasmi/)).toBeInTheDocument();
    expect(screen.getByText(/VendraLoop disediakan oleh Pasukan 6bytestech, sebuah projek hackathon universiti\./)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "English" }));
    expect(screen.getByRole("heading", { name: "Terms of Use", level: 1 })).toBeInTheDocument();
    expect(screen.getByText(/Draft · Effective date pending production release/)).toBeInTheDocument();
    expect(screen.getByText(/VendraLoop is provided by Team 6bytestech, a university hackathon project\./)).toBeInTheDocument();
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it.each(["terms", "privacy"] as const)("formats a configured %s release date in both languages", async (document) => {
    const user = userEvent.setup();
    mocks.effectiveDate = "2030-01-13"; // Synthetic release date for this test.
    renderLegal(<LegalDocumentPage document={document} />);

    expect(screen.getByText(/Effective date: 13 January 2030/)).toBeInTheDocument();
    expect(screen.queryByText(/Draft ·/)).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Bahasa Melayu" }));
    expect(screen.getByText(/Tarikh kuat kuasa: 13 Januari 2030/)).toBeInTheDocument();
    expect(screen.queryByText(/Draf ·/)).not.toBeInTheDocument();
  });
});
