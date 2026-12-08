import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactElement } from "react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QuickHealthReport } from "../features/machines/QuickHealthReport";
import { ReportQrCard } from "../features/machines/ReportQrCard";
import { LanguageProvider } from "../i18n/LanguageContext";
import { buildReportLink, isReportToken, type CustomerReportRow } from "../lib/customerReports";
import { CustomerReportPage } from "../pages/CustomerReportPage";

const TOKEN = "0123456789abcdef0123456789abcdef";
const NEW_TOKEN = "fedcba9876543210fedcba9876543210";
const MACHINE_ID = "machine-1";
const DEMO_EMAIL = "demo@vendraloop.test";

type Result = { data: unknown; error: { message: string } | null };

const mocks = vi.hoisted(() => ({
  session: null as unknown,
  rpc: vi.fn(),
  /** Answers every `from(table)...` query; `ops` lists the builder calls in order. */
  query: vi.fn(),
  listOpenHealthIssues: vi.fn(),
}));

/** Supabase query builder stand-in: every call returns itself; awaiting it asks `mocks.query`. */
function makeQuery(table: string): Record<string, unknown> {
  const ops: { name: string; args: unknown[] }[] = [];
  const builder: Record<string, unknown> = {};
  for (const name of ["select", "eq", "neq", "order", "returns", "update", "single"]) {
    builder[name] = (...args: unknown[]) => {
      ops.push({ name, args });
      return builder;
    };
  }
  builder.then = (resolve: (value: Result) => unknown, reject: (reason: unknown) => unknown) =>
    Promise.resolve()
      .then(() => mocks.query(table, ops) as Result)
      .then(resolve, reject);
  return builder;
}

vi.mock("../lib/supabase", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/supabase")>();
  return {
    ...actual,
    getSupabaseClient: () => ({
      rpc: mocks.rpc,
      from: (table: string) => makeQuery(table),
      auth: {
        getSession: () => Promise.resolve({ data: { session: mocks.session } }),
        onAuthStateChange: (callback: (event: string, value: unknown) => void) => {
          callback("INITIAL_SESSION", mocks.session);
          return { data: { subscription: { unsubscribe: () => undefined } } };
        },
      },
    }),
    listOpenHealthIssues: mocks.listOpenHealthIssues,
  };
});

function renderWithLanguage(ui: ReactElement, path = "/") {
  return render(
    <LanguageProvider>
      <MemoryRouter initialEntries={[path]}>{ui}</MemoryRouter>
    </LanguageProvider>,
  );
}

function renderReportPage(token = TOKEN) {
  return renderWithLanguage(
    <Routes>
      <Route path="/report/:token" element={<CustomerReportPage />} />
    </Routes>,
    `/report/${token}`,
  );
}

/** `rpc` answers: the machine for the form, and a successful send unless a test says otherwise. */
function answerRpc(submit: Result = { data: null, error: null }): void {
  mocks.rpc.mockImplementation((name: string) => {
    if (name === "get_report_machine") {
      return Promise.resolve({ data: [{ name: "UiTM Library", location_name: "Blok A" }], error: null });
    }
    if (name === "submit_customer_report") return Promise.resolve(submit);
    return Promise.resolve({ data: null, error: { message: `unexpected rpc ${name}` } });
  });
}

function submitCalls(): unknown[] {
  return mocks.rpc.mock.calls.filter(([name]) => name === "submit_customer_report");
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.session = null;
  mocks.listOpenHealthIssues.mockResolvedValue([]);
  mocks.query.mockReturnValue({ data: [], error: null });
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("Report link helpers", () => {
  it("builds the sticker link from the token, never the machine id", () => {
    expect(buildReportLink(TOKEN, "https://vendraloop.vercel.app")).toBe(
      `https://vendraloop.vercel.app/report/${TOKEN}`,
    );
  });

  it("accepts only 32 lowercase hex characters as a sticker code", () => {
    expect(isReportToken(TOKEN)).toBe(true);
    expect(isReportToken(undefined)).toBe(false);
    expect(isReportToken("machine-1")).toBe(false);
    expect(isReportToken(TOKEN.toUpperCase())).toBe(false);
    expect(isReportToken(`${TOKEN}0`)).toBe(false);
  });
});

describe("Customer report page (QR sticker)", () => {
  it("names the machine and sends a report without a phone number", async () => {
    answerRpc();
    const user = userEvent.setup();
    renderReportPage();

    expect(await screen.findByText("Machine: UiTM Library")).toBeInTheDocument();
    expect(screen.getByText("Blok A")).toBeInTheDocument();
    const privacyNotice = screen.getByText(/Your phone number is optional and shared only with your permission/);
    expect(within(privacyNotice).getByRole("link", { name: "Privacy Policy" }))
      .toHaveAttribute("href", "/privacy-policy");
    expect(screen.queryByRole("navigation")).not.toBeInTheDocument();
    expect(mocks.rpc).toHaveBeenCalledWith("get_report_machine", { p_token: TOKEN });

    // Nothing picked yet: the form asks first and sends nothing.
    await user.click(screen.getByRole("button", { name: "Send report" }));
    expect(screen.getByText("Please pick what went wrong.")).toBeInTheDocument();
    expect(submitCalls()).toHaveLength(0);

    await user.click(screen.getByRole("radio", { name: "Item stuck" }));
    await user.type(screen.getByLabelText("More details (optional)"), "  B2 stuck  ");
    await user.click(screen.getByRole("button", { name: "Send report" }));

    expect(await screen.findByRole("heading", { name: "Thank you, your report was sent" })).toHaveFocus();
    expect(submitCalls()).toEqual([
      [
        "submit_customer_report",
        { p_token: TOKEN, p_category: "item_stuck", p_note: "B2 stuck", p_phone: null, p_phone_consent: false },
      ],
    ]);
    expect(screen.queryByText(/may contact you/)).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Report another problem" }));
    expect(screen.getByRole("radio", { name: "Item stuck" })).not.toBeChecked();
  });

  it("only sends a phone number after the customer agrees to share it", async () => {
    answerRpc();
    const user = userEvent.setup();
    renderReportPage();

    await user.click(await screen.findByRole("radio", { name: "Paid but got nothing / no change" }));
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();

    const phone = screen.getByLabelText("Phone number (optional)");
    await user.type(phone, "12");
    await user.click(screen.getByRole("button", { name: "Send report" }));
    expect(screen.getByText("Please enter a phone number, for example 012-345 6789.")).toBeInTheDocument();
    expect(phone).toHaveAttribute("aria-invalid", "true");

    await user.clear(phone);
    await user.type(phone, "012-345 6789");
    await user.click(screen.getByRole("button", { name: "Send report" }));
    expect(
      screen.getByText("Please tick the box to share your number, or clear the phone number."),
    ).toBeInTheDocument();
    expect(submitCalls()).toHaveLength(0);

    await user.click(screen.getByRole("checkbox", { name: /I agree to share my phone number/ }));
    await user.click(screen.getByRole("button", { name: "Send report" }));

    expect(await screen.findByText(/may contact you on the number you gave/)).toBeInTheDocument();
    expect(submitCalls()).toEqual([
      [
        "submit_customer_report",
        { p_token: TOKEN, p_category: "payment", p_note: null, p_phone: "60123456789", p_phone_consent: true },
      ],
    ]);
  });

  it("says the link is not working for a wrong, replaced or badly typed sticker", async () => {
    answerRpc();
    const { unmount } = renderReportPage("not-a-token");
    expect(await screen.findByRole("heading", { name: "This link is not working" })).toBeInTheDocument();
    expect(mocks.rpc).not.toHaveBeenCalled();
    unmount();

    mocks.rpc.mockResolvedValue({ data: [], error: null });
    renderReportPage();
    expect(await screen.findByRole("heading", { name: "This link is not working" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Send report" })).not.toBeInTheDocument();
  });

  it("switches to the not-working message when the sticker is replaced while the form is open", async () => {
    answerRpc({ data: null, error: { message: "REPORT_LINK_INVALID" } });
    const user = userEvent.setup();
    renderReportPage();

    await user.click(await screen.findByRole("radio", { name: "Machine not working" }));
    await user.click(screen.getByRole("button", { name: "Send report" }));
    expect(await screen.findByRole("heading", { name: "This link is not working" })).toBeInTheDocument();
  });

  it("explains the hourly limit and network problems, and keeps the form filled in", async () => {
    answerRpc({ data: null, error: { message: "TOO_MANY_REPORTS" } });
    const user = userEvent.setup();
    renderReportPage();

    await user.click(await screen.findByRole("radio", { name: "Something else" }));
    await user.click(screen.getByRole("button", { name: "Send report" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/many reports in the last hour/);

    answerRpc({ data: null, error: { message: "Failed to fetch" } });
    await user.click(screen.getByRole("button", { name: "Send report" }));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent(/couldn't send your report/));
    expect(screen.getByRole("radio", { name: "Something else" })).toBeChecked();
    expect(screen.getByRole("button", { name: "Send report" })).toBeEnabled();
  });

  it("offers to try again when the form cannot be opened", async () => {
    mocks.rpc.mockResolvedValueOnce({ data: null, error: { message: "Failed to fetch" } });
    const user = userEvent.setup();
    renderReportPage();

    expect(await screen.findByRole("alert")).toHaveTextContent(/couldn't open the form/);
    answerRpc();
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Machine: UiTM Library")).toBeInTheDocument();
  });

  it("thanks a spam bot that fills the hidden field, but sends nothing", async () => {
    answerRpc();
    const user = userEvent.setup();
    const { container } = renderReportPage();

    await user.click(await screen.findByRole("radio", { name: "Item stuck" }));
    const trap = container.querySelector<HTMLInputElement>('input[name="website"]');
    expect(trap).not.toBeNull();
    await user.type(trap as HTMLInputElement, "http://spam.example");
    await user.click(screen.getByRole("button", { name: "Send report" }));

    expect(await screen.findByRole("heading", { name: "Thank you, your report was sent" })).toBeInTheDocument();
    expect(submitCalls()).toHaveLength(0);
  });

  it("works in Bahasa Melayu", async () => {
    answerRpc();
    const user = userEvent.setup();
    renderReportPage();

    await screen.findByText("Machine: UiTM Library");
    await user.click(screen.getByRole("button", { name: "Bahasa Melayu" }));
    expect(screen.getByRole("heading", { name: "Lapor masalah" })).toBeInTheDocument();
    expect(screen.getByText("Mesin: UiTM Library")).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Barang tersangkut" })).toBeInTheDocument();
    expect(document.documentElement.lang).toBe("ms");

    await user.click(screen.getByRole("button", { name: "Hantar laporan" }));
    expect(screen.getByText("Sila pilih masalah yang berlaku.")).toBeInTheDocument();
  });
});

const REPORTS: CustomerReportRow[] = [
  {
    id: "report-1",
    machine_id: MACHINE_ID,
    category: "item_stuck",
    note: "B2 stuck after paying",
    phone: "60123456789",
    status: "pending",
    health_issue_id: null,
    created_at: "2026-12-05T08:00:00.000Z",
  },
];

/** Customer report reads and status updates for the owner tests. */
function answerOwnerQueries(rows: CustomerReportRow[]): void {
  mocks.query.mockImplementation((table: string, ops: { name: string; args: unknown[] }[]) => {
    if (table !== "customer_reports") return { data: [], error: null };
    const update = ops.find((op) => op.name === "update");
    if (!update) return { data: rows, error: null };
    const id = ops.find((op) => op.name === "eq")?.args[1];
    const status = (update.args[0] as { status: CustomerReportRow["status"] }).status;
    const saved = rows.find((row) => row.id === id);
    return { data: saved ? { ...saved, status, phone: status === "resolved" ? null : saved.phone } : null, error: null };
  });
}

describe("Customer reports on the machine card (owner)", () => {
  function renderProblems() {
    return renderWithLanguage(<QuickHealthReport ownerId="owner-1" machineId={MACHINE_ID} />);
  }

  it("lists a new report with the note and ways to contact the customer", async () => {
    answerOwnerQueries(REPORTS);
    renderProblems();

    expect(await screen.findByRole("heading", { name: "From customers" })).toBeInTheDocument();
    expect(screen.getByText("Item stuck")).toBeInTheDocument();
    expect(screen.getByText("New")).toBeInTheDocument();
    expect(screen.getByText("“B2 stuck after paying”")).toBeInTheDocument();
    expect(screen.getByText("Customer's number: +60123456789")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Call the customer about the Item stuck report" })).toHaveAttribute(
      "href",
      "tel:+60123456789",
    );
    expect(
      screen.getByRole("link", { name: "WhatsApp the customer about the Item stuck report" }),
    ).toHaveAttribute("href", "https://wa.me/60123456789");
  });

  it("puts new customer reports first, with one main action and a quiet second choice", async () => {
    answerOwnerQueries(REPORTS);
    renderProblems();

    const fromCustomers = await screen.findByRole("heading", { name: "From customers" });
    const toFix = screen.getByRole("heading", { name: "To fix on your next visit" });
    expect(fromCustomers.compareDocumentPosition(toFix) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByRole("button", { name: "Add the Item stuck report to the repair list" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "The Item stuck report is not a problem" })).toHaveTextContent("Not a problem");
    expect(screen.queryByRole("button", { name: /as seen/ })).not.toBeInTheDocument();
  });

  it("adds a report to the repair list, which shows it under open problems at once", async () => {
    answerOwnerQueries(REPORTS);
    mocks.rpc.mockResolvedValue({
      data: {
        id: "issue-9",
        machine_id: MACHINE_ID,
        issue_type: "coil_jam",
        severity: "moderate",
        status: "open",
        description: "Customer report (item stuck): B2 stuck after paying",
        reported_at: "2026-12-05T09:00:00.000Z",
        owner_id: "owner-1",
      },
      error: null,
    });
    const user = userEvent.setup();
    renderProblems();

    await user.click(
      await screen.findByRole("button", { name: "Add the Item stuck report to the repair list" }),
    );
    expect(mocks.rpc).toHaveBeenCalledWith("turn_customer_report_into_issue", { p_report_id: "report-1" });
    expect(await screen.findByText("Added to the repair list as Jammed slot.")).toBeInTheDocument();
    expect(screen.getByText("In repair list")).toBeInTheDocument();
    expect(screen.getByText("Seen")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /to the repair list/ })).not.toBeInTheDocument();

    const toFix = screen.getByRole("heading", { name: "To fix on your next visit" }).parentElement as HTMLElement;
    expect(within(toFix).getByText("Jammed slot")).toBeInTheDocument();
    expect(within(toFix).getByText(/^From a customer · /)).toBeInTheDocument();
    // Already on the list, so "Jammed slot" is no longer offered as a new report.
    expect(screen.queryByRole("button", { name: "Jammed slot" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Warm fridge" })).toBeInTheDocument();
    // The report stays, on the repair list now, and can be closed.
    expect(screen.getByRole("button", { name: "Close the Item stuck report" })).toBeInTheDocument();
  });

  it("marks a report as not a problem: it disappears and the customer's number is deleted", async () => {
    answerOwnerQueries(REPORTS);
    const user = userEvent.setup();
    renderProblems();

    await user.click(await screen.findByRole("button", { name: "The Item stuck report is not a problem" }));
    expect(await screen.findByText("Report closed. The customer's number was deleted.")).toBeInTheDocument();
    expect(screen.queryByText("“B2 stuck after paying”")).not.toBeInTheDocument();
    expect(screen.getByText("No new customer reports.")).toBeInTheDocument();
  });

  it("shows a plain message when an action fails, and keeps the report", async () => {
    answerOwnerQueries(REPORTS);
    mocks.rpc.mockResolvedValue({ data: null, error: { message: "network" } });
    const user = userEvent.setup();
    renderProblems();

    await user.click(
      await screen.findByRole("button", { name: "Add the Item stuck report to the repair list" }),
    );
    expect(await screen.findByRole("alert")).toHaveTextContent("We couldn't save that. Please try again.");
    expect(screen.getByText("“B2 stuck after paying”")).toBeInTheDocument();
  });

  it("tucks new reports under 'Report another problem' and says when every type is on the list", async () => {
    answerOwnerQueries([]);
    mocks.listOpenHealthIssues.mockResolvedValue(
      (["cooling", "coil_jam", "payment"] as const).map((type, index) => ({
        id: `issue-${index}`, machine_id: MACHINE_ID, issue_type: type, severity: "moderate", status: "open",
        description: "Owner 1-tap report", reported_at: "2026-12-05T09:00:00.000Z",
      })),
    );
    renderProblems();

    const summary = await screen.findByText("Report another problem");
    const details = summary.closest("details") as HTMLDetailsElement;
    expect(details.open).toBe(false);
    expect(within(details).getByText("Every problem type here is already on your list.")).toBeInTheDocument();
    expect(screen.getAllByText(/^You reported · /)).toHaveLength(3);
  });

  it("stays out of the way when there are no customer reports", async () => {
    answerOwnerQueries([]);
    renderProblems();

    expect(await screen.findByText("No open problems.")).toBeInTheDocument();
    await waitFor(() => expect(mocks.query).toHaveBeenCalled());
    expect(screen.queryByRole("heading", { name: "From customers" })).not.toBeInTheDocument();
  });
});

describe("QR sticker for customers (owner)", () => {
  function answerToken(): void {
    mocks.query.mockImplementation((table: string) =>
      table === "machines" ? { data: { report_token: TOKEN }, error: null } : { data: [], error: null },
    );
  }

  function renderCard() {
    return renderWithLanguage(
      <ReportQrCard machineId={MACHINE_ID} machineName="UiTM Library" machineCode="VM-01" />,
    );
  }

  it("shows the sticker on request with a QR code and the link inside it, in both languages", async () => {
    answerToken();
    const user = userEvent.setup();
    renderCard();

    expect(mocks.query).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Show QR sticker" }));

    const qr = await screen.findByRole("img", {
      name: "QR code that opens the problem report form for UiTM Library",
    });
    expect(qr.querySelector("path")?.getAttribute("d")).toMatch(/^M\d+ \d+h1v1h-1z/);
    expect(screen.getByText(`https://vendraloop.vercel.app/report/${TOKEN}`)).toBeInTheDocument();
    expect(screen.getByText("Problem with this machine?")).toBeInTheDocument();
    expect(screen.getByText("Ada masalah dengan mesin ini?")).toBeInTheDocument();
    expect(screen.getByText("UiTM Library · VM-01")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Hide QR sticker" })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
  });

  it("marks only the selected sticker during print and clears it after each print", async () => {
    answerToken();
    const user = userEvent.setup();
    renderWithLanguage(
      <>
        <section aria-label="Library machine">
          <ReportQrCard machineId={MACHINE_ID} machineName="UiTM Library" machineCode="VM-01" />
        </section>
        <section aria-label="Hall machine">
          <ReportQrCard machineId="machine-2" machineName="Main Hall" machineCode="VM-02" />
        </section>
      </>,
    );

    const library = within(screen.getByRole("region", { name: "Library machine" }));
    const hall = within(screen.getByRole("region", { name: "Hall machine" }));
    const libraryLabel = "UiTM Library · VM-01";
    const hallLabel = "Main Hall · VM-02";
    await user.click(library.getByRole("button", { name: "Show QR sticker" }));
    await user.click(hall.getByRole("button", { name: "Show QR sticker" }));
    await library.findByText(libraryLabel);
    await hall.findByText(hallLabel);
    const printTargets: string[][] = [];
    const print = vi.spyOn(window, "print").mockImplementation(() => {
      printTargets.push(Array.from(
        document.querySelectorAll('[data-print-sticker="active"]'),
        (sticker) => sticker.textContent ?? "",
      ));
    });

    try {
      const printHall = hall.getByRole("button", { name: "Print sticker" });
      expect(printHall).toBeEnabled();
      await user.click(printHall);
      expect(printTargets).toEqual([[expect.stringContaining(hallLabel)]]);
      window.dispatchEvent(new Event("afterprint"));
      expect(document.querySelector('[data-print-sticker="active"]')).toBeNull();

      await user.click(library.getByRole("button", { name: "Print sticker" }));
      expect(printTargets[1]).toEqual([expect.stringContaining(libraryLabel)]);
      expect(print).toHaveBeenCalledTimes(2);
      window.dispatchEvent(new Event("afterprint"));
      expect(document.querySelector('[data-print-sticker="active"]')).toBeNull();
    } finally {
      print.mockRestore();
    }
  });

  it("makes a new QR only after the owner confirms, and shows the new link", async () => {
    answerToken();
    mocks.rpc.mockResolvedValue({ data: NEW_TOKEN, error: null });
    const user = userEvent.setup();
    renderCard();

    await user.click(screen.getByRole("button", { name: "Show QR sticker" }));
    await user.click(await screen.findByRole("button", { name: "Make a new QR" }));
    expect(screen.getByText("Make a new QR for UiTM Library?")).toBeInTheDocument();
    expect(mocks.rpc).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Keep this QR" }));
    expect(screen.queryByText("Make a new QR for UiTM Library?")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Make a new QR" }));
    await user.click(screen.getByRole("button", { name: "Make new QR" }));
    expect(mocks.rpc).toHaveBeenCalledWith("renew_report_token", { p_machine_id: MACHINE_ID });
    expect(await screen.findByText("New QR ready. Print it and replace the old sticker.")).toBeInTheDocument();
    expect(screen.getByText(`https://vendraloop.vercel.app/report/${NEW_TOKEN}`)).toBeInTheDocument();
  });

  it("hides Make a new QR in the shared demo account, so the printed sample keeps working", async () => {
    vi.stubEnv("VITE_DEMO_EMAIL", DEMO_EMAIL);
    vi.stubEnv("VITE_DEMO_PASSWORD", "demo-pass-123");
    mocks.session = { access_token: "token", user: { id: "demo-1", email: DEMO_EMAIL } };
    answerToken();
    const user = userEvent.setup();
    renderCard();

    await user.click(screen.getByRole("button", { name: "Show QR sticker" }));
    expect(await screen.findByRole("button", { name: "Print sticker" })).toBeInTheDocument();
    expect(screen.getByText(/Making a new QR is turned off in the demo account/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Make a new QR" })).not.toBeInTheDocument();
  });

  it("says so when the QR code cannot be loaded", async () => {
    mocks.query.mockReturnValue({ data: null, error: { message: "network" } });
    const user = userEvent.setup();
    renderCard();

    await user.click(screen.getByRole("button", { name: "Show QR sticker" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("We couldn't load the QR code.");
  });
});
