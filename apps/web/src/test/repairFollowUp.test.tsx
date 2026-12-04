import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { QuickHealthReport } from "../features/machines/QuickHealthReport";
import { RepairContactProvider } from "../features/repair/RepairContactContext";
import { RepairFollowUp } from "../features/repair/RepairFollowUp";
import { buildRepairMessage, normalizePhone } from "../features/repair/repairMessage";
import { LanguageProvider } from "../i18n/LanguageContext";
import type { RepairContact } from "../lib/ownerSettings";

const account = vi.hoisted(() => ({
  loadRepairContact: vi.fn<(ownerId: string) => Promise<RepairContact | null>>(),
  saveRepairContact: vi.fn<(ownerId: string, contact: RepairContact) => Promise<void>>(),
}));

vi.mock("../lib/ownerSettings", () => account);

const health = vi.hoisted(() => ({
  listOpenHealthIssues: vi.fn(),
  reportHealthIssue: vi.fn(),
  resolveHealthIssue: vi.fn(),
}));

vi.mock("../lib/supabase", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/supabase")>();
  return { ...actual, ...health };
});

const MACHINE = { name: "UiTM Library", code: "VM-04", location: "UiTM Shah Alam" };
const PROBLEMS = [{ label: "Warm fridge", reportedAt: "4 Dec 2026, 9:00 am" }];

function renderWith(children: ReactNode, language: "en" | "ms" = "en") {
  return render(
    <LanguageProvider initialLanguage={language}>
      <RepairContactProvider ownerId="owner-1">{children}</RepairContactProvider>
    </LanguageProvider>,
  );
}

function messageIn(link: HTMLElement): { phone: string; text: string } {
  const href = link.getAttribute("href") ?? "";
  const [base, query] = href.split("?text=");
  return { phone: base.replace("https://wa.me/", ""), text: decodeURIComponent(query ?? "") };
}

describe("normalizePhone", () => {
  it("adds Malaysia's 60 to local numbers and keeps other country codes", () => {
    expect(normalizePhone("012-345 6789")).toBe("60123456789");
    expect(normalizePhone("(03) 5544 1234")).toBe("60355441234");
    expect(normalizePhone("+60 12-345 6789")).toBe("60123456789");
    expect(normalizePhone("+65 9123 4567")).toBe("6591234567");
  });

  it("refuses things that are not a usable phone number", () => {
    expect(normalizePhone("")).toBeNull();
    expect(normalizePhone("abc")).toBeNull();
    expect(normalizePhone("012-34x 6789")).toBeNull();
    expect(normalizePhone("12345")).toBeNull();
    expect(normalizePhone("+0123456789")).toBeNull();
    expect(normalizePhone("1234567890123456")).toBeNull();
  });
});

describe("buildRepairMessage", () => {
  it("writes who, which machine, each problem with its time, and a closing ask", () => {
    const text = buildRepairMessage(
      {
        greeting: "Hi {name}, my vending machine needs a repair.",
        machineLine: "Machine: {machine} ({code}), {location}",
        problemsTitle: "Problem:",
        problemLine: "{problem} (reported {time})",
        closing: "When can you come to check it? Thank you.",
      },
      "Ah Seng",
      MACHINE,
      [...PROBLEMS, { label: "Jammed slot", reportedAt: "3 Dec 2026, 5:00 pm" }],
    );
    expect(text).toBe(
      [
        "Hi Ah Seng, my vending machine needs a repair.",
        "",
        "Machine: UiTM Library (VM-04), UiTM Shah Alam",
        "Problem:",
        "- Warm fridge (reported 4 Dec 2026, 9:00 am)",
        "- Jammed slot (reported 3 Dec 2026, 5:00 pm)",
        "",
        "When can you come to check it? Thank you.",
      ].join("\n"),
    );
  });
});

describe("Send to your repair person (#2)", () => {
  beforeEach(() => {
    account.loadRepairContact.mockReset().mockResolvedValue(null);
    account.saveRepairContact.mockReset().mockResolvedValue(undefined);
  });

  it("asks for the repair person first, checks the number, then saves and shows the WhatsApp button", async () => {
    renderWith(<RepairFollowUp machine={MACHINE} problems={PROBLEMS} />);

    const name = await screen.findByLabelText("Repair person's name");
    fireEvent.change(name, { target: { value: "  Ah Seng  " } });
    fireEvent.change(screen.getByLabelText("WhatsApp number"), { target: { value: "12345" } });
    fireEvent.click(screen.getByRole("button", { name: "Save repair person" }));

    expect(
      await screen.findByText("Please enter a phone number, for example 012-345 6789."),
    ).toBeInTheDocument();
    expect(account.saveRepairContact).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText("WhatsApp number"), {
      target: { value: "012-345 6789" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save repair person" }));

    const link = await screen.findByRole("link", { name: "Send to Ah Seng on WhatsApp" });
    expect(account.saveRepairContact).toHaveBeenCalledWith("owner-1", {
      name: "Ah Seng",
      phone: "60123456789",
    });
    expect(screen.getByText("Repair person saved.")).toBeInTheDocument();
    const { phone, text } = messageIn(link);
    expect(phone).toBe("60123456789");
    expect(text).toContain("Machine: UiTM Library (VM-04), UiTM Shah Alam");
    expect(text).toContain("- Warm fridge (reported 4 Dec 2026, 9:00 am)");
  });

  it("asks for a name when it is left empty", async () => {
    renderWith(<RepairFollowUp machine={MACHINE} problems={PROBLEMS} />);
    fireEvent.change(await screen.findByLabelText("WhatsApp number"), {
      target: { value: "012-345 6789" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save repair person" }));
    expect(await screen.findByText("Please enter a name.")).toBeInTheDocument();
    expect(account.saveRepairContact).not.toHaveBeenCalled();
  });

  it("goes straight to the WhatsApp button when a repair person is already saved, and can change them", async () => {
    account.loadRepairContact.mockResolvedValue({ name: "Kak Ros", phone: "60191112222" });
    renderWith(<RepairFollowUp machine={MACHINE} problems={PROBLEMS} />);

    const link = await screen.findByRole("link", { name: "Send to Kak Ros on WhatsApp" });
    expect(messageIn(link).phone).toBe("60191112222");
    expect(screen.getByText("+60191112222")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Change" }));
    expect(screen.getByLabelText("Repair person's name")).toHaveValue("Kak Ros");
    expect(screen.getByLabelText("WhatsApp number")).toHaveValue("+60191112222");
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.getByRole("link", { name: "Send to Kak Ros on WhatsApp" })).toBeInTheDocument();
  });

  it("shares one saved repair person across every machine card", async () => {
    renderWith(
      <>
        <div data-testid="first">
          <RepairFollowUp machine={MACHINE} problems={PROBLEMS} />
        </div>
        <div data-testid="second">
          <RepairFollowUp
            machine={{ name: "Section 7 Shop", code: "VM-07", location: "Seksyen 7" }}
            problems={[{ label: "Jammed slot", reportedAt: "4 Dec 2026" }]}
          />
        </div>
      </>,
    );
    const first = screen.getByTestId("first");
    fireEvent.change(await within(first).findByLabelText("Repair person's name"), {
      target: { value: "Ah Seng" },
    });
    fireEvent.change(within(first).getByLabelText("WhatsApp number"), {
      target: { value: "0123456789" },
    });
    fireEvent.click(within(first).getByRole("button", { name: "Save repair person" }));

    const secondLink = await within(screen.getByTestId("second")).findByRole("link", {
      name: "Send to Ah Seng on WhatsApp",
    });
    expect(messageIn(secondLink).text).toContain("Section 7 Shop (VM-07)");
    expect(account.loadRepairContact).toHaveBeenCalledTimes(1);
  });

  it("keeps the form and says so when saving fails", async () => {
    account.saveRepairContact.mockRejectedValue(new Error("offline"));
    renderWith(<RepairFollowUp machine={MACHINE} problems={PROBLEMS} />);
    fireEvent.change(await screen.findByLabelText("Repair person's name"), {
      target: { value: "Ah Seng" },
    });
    fireEvent.change(screen.getByLabelText("WhatsApp number"), { target: { value: "0123456789" } });
    fireEvent.click(screen.getByRole("button", { name: "Save repair person" }));

    expect(await screen.findByText("We couldn't save this. Please try again.")).toBeInTheDocument();
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Repair person's name")).toHaveValue("Ah Seng");
  });

  it("says so when the repair person cannot be loaded", async () => {
    account.loadRepairContact.mockRejectedValue(new Error("offline"));
    renderWith(<RepairFollowUp machine={MACHINE} problems={PROBLEMS} />);
    expect(
      await screen.findByText("We couldn't load your repair person. Please refresh the page."),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText("Repair person's name")).not.toBeInTheDocument();
  });

  it("shows nothing when there are no open problems, or outside the Machines page", async () => {
    const { container } = renderWith(<RepairFollowUp machine={MACHINE} problems={[]} />);
    await waitFor(() => expect(account.loadRepairContact).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();

    const outside = render(
      <LanguageProvider>
        <RepairFollowUp machine={MACHINE} problems={PROBLEMS} />
      </LanguageProvider>,
    );
    expect(outside.container).toBeEmptyDOMElement();
  });

  it("writes the button and message in Bahasa Melayu", async () => {
    account.loadRepairContact.mockResolvedValue({ name: "Kak Ros", phone: "60191112222" });
    renderWith(<RepairFollowUp machine={MACHINE} problems={PROBLEMS} />, "ms");
    const link = await screen.findByRole("link", { name: "Hantar kepada Kak Ros di WhatsApp" });
    const { text } = messageIn(link);
    expect(text).toContain("Salam Kak Ros, mesin layan diri saya perlu dibaiki.");
    expect(text).toContain("Mesin: UiTM Library (VM-04), UiTM Shah Alam");
  });
});

describe("Report a problem, then send it to the repair person (#2)", () => {
  beforeEach(() => {
    account.loadRepairContact.mockReset().mockResolvedValue({ name: "Ah Seng", phone: "60123456789" });
    health.listOpenHealthIssues.mockReset().mockResolvedValue([]);
    health.reportHealthIssue.mockReset().mockResolvedValue({
      id: "issue-1",
      machine_id: "m1",
      issue_type: "cooling",
      severity: "warning",
      status: "open",
      description: "",
      reported_at: "2026-12-05T01:00:00Z",
    });
  });

  it("shows the WhatsApp step only after a problem is reported", async () => {
    renderWith(<QuickHealthReport ownerId="owner-1" machineId="m1" machine={MACHINE} />);

    await screen.findByText("No open problems.");
    expect(screen.queryByRole("link", { name: /Send to Ah Seng/ })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Warm fridge" }));
    const link = await screen.findByRole("link", { name: "Send to Ah Seng on WhatsApp" });
    expect(messageIn(link).text).toContain("- Warm fridge (reported ");
    expect(health.reportHealthIssue).toHaveBeenCalledWith("owner-1", "m1", "cooling");
  });
});
