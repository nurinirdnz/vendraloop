import type { ReactElement } from "react";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AuthForm } from "../features/auth/AuthForm";
import { PRIVACY_VERSION, TERMS_VERSION, TRAINING_VERSION } from "../features/legal/documents";
import { AddMachineWizard } from "../features/machines/AddMachineWizard";
import { NextVisitCard } from "../features/decision/NextVisitCard";
import {
  formatVisitDate,
  localDateString,
  pickUrgentItems,
  summariseSales,
} from "../features/decision/nextVisit";
import { QuickHealthReport } from "../features/machines/QuickHealthReport";
import { SlotGrid } from "../features/machines/SlotGrid";
import { getSlotStatus } from "../features/machines/slotStatus";
import {
  buildShoppingList,
  buildWhatsAppText,
  buildWhatsAppUrl,
  type WhatsAppCopy,
} from "../lib/shopping";
import type { MachineWithSlots, SlotRow } from "../lib/supabase";
import { en, type TranslationDictionary } from "../i18n/en";
import { ms } from "../i18n/ms";
import type { MachineDecisionSignal, SlotDecision } from "../types/api";
import { LanguageProvider } from "../i18n/LanguageContext";
import { MachinesPage } from "../pages/MachinesPage";
import { ShoppingPage } from "../pages/ShoppingPage";
import { AppRoutes } from "../routes/AppRoutes";
import { SystemHealthPanel } from "../features/health/SystemHealthPanel";

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
  auth: {
    getSession: vi.fn(),
    onAuthStateChange: vi.fn(),
    signInWithPassword: vi.fn(),
    signUp: vi.fn(),
    signOut: vi.fn(),
  },
  createMachineWithSlots: vi.fn(),
  addSlotToMachine: vi.fn(),
  listOwnerMachines: vi.fn(),
  saveStockUpdate: vi.fn(),
  listOpenHealthIssues: vi.fn(),
  reportHealthIssue: vi.fn(),
  resolveHealthIssue: vi.fn(),
  listRecentSales: vi.fn(),
  fetchDecisionRecommendation: vi.fn(),
}));

vi.mock("../lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/api")>();
  return { ...actual, fetchDecisionRecommendation: mocks.fetchDecisionRecommendation };
});

vi.mock("../lib/supabase", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/supabase")>();
  return {
    ...actual,
    getSupabaseClient: () => ({ auth: mocks.auth, rpc: mocks.rpc }),
    createMachineWithSlots: mocks.createMachineWithSlots,
    addSlotToMachine: mocks.addSlotToMachine,
    listOwnerMachines: mocks.listOwnerMachines,
    saveStockUpdate: mocks.saveStockUpdate,
    listOpenHealthIssues: mocks.listOpenHealthIssues,
    listRecentSales: mocks.listRecentSales,
    reportHealthIssue: mocks.reportHealthIssue,
    resolveHealthIssue: mocks.resolveHealthIssue,
  };
});

function renderWithLanguage(ui: ReactElement) {
  return render(
    <LanguageProvider>
      <MemoryRouter>{ui}</MemoryRouter>
    </LanguageProvider>,
  );
}

/** The form has a mode tab and a submit button with the same text; pick the submit one. */
function submitButton(name: string): HTMLElement {
  const match = screen.getAllByRole("button", { name }).find((el) => el.getAttribute("type") === "submit");
  if (!match) throw new Error(`No submit button named ${name}`);
  return match;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.rpc.mockResolvedValue({
    data: {
      terms_version: TERMS_VERSION, privacy_version: PRIVACY_VERSION, training_version: TRAINING_VERSION,
      accepted_at: "2026-12-07T00:00:00Z", is_demo: false, training_allowed: false,
    },
    error: null,
  });
  mocks.auth.getSession.mockResolvedValue({ data: { session: null } });
  mocks.auth.onAuthStateChange.mockReturnValue({
    data: { subscription: { unsubscribe: vi.fn() } },
  });
});

describe("AuthForm (VEN-16)", () => {
  it("shows field errors and does not call Supabase when input is invalid", async () => {
    const user = userEvent.setup();
    renderWithLanguage(<AuthForm />);

    await user.type(screen.getByLabelText("Email"), "not-an-email");
    await user.type(screen.getByLabelText("Password"), "123");
    await user.click(submitButton("Sign in"));

    expect(screen.getByText(/enter a valid email address/i)).toBeInTheDocument();
    expect(screen.getByText(/password must be at least 6 characters/i)).toBeInTheDocument();
    expect(screen.getByLabelText("Email")).toHaveAttribute("aria-invalid", "true");
    expect(mocks.auth.signInWithPassword).not.toHaveBeenCalled();
  });

  it("signs in with a trimmed lowercase email and explains wrong passwords plainly", async () => {
    mocks.auth.signInWithPassword.mockResolvedValue({
      data: { session: null, user: null },
      error: { code: "invalid_credentials", message: "Invalid login credentials" },
    });
    const user = userEvent.setup();
    renderWithLanguage(<AuthForm />);

    await user.type(screen.getByLabelText("Email"), "  Owner@Example.com ");
    await user.type(screen.getByLabelText("Password"), "secret123");
    await user.click(submitButton("Sign in"));

    expect(mocks.auth.signInWithPassword).toHaveBeenCalledWith({
      email: "owner@example.com",
      password: "secret123",
    });
    expect(await screen.findByRole("alert")).toHaveTextContent(/wrong email or password/i);
  });

  it("asks the owner to check their email when sign-up needs confirmation", async () => {
    mocks.auth.signUp.mockResolvedValue({
      data: { session: null, user: { id: "u1", identities: [{ id: "i1" }] } },
      error: null,
    });
    const user = userEvent.setup();
    renderWithLanguage(<AuthForm />);

    await user.click(screen.getByRole("button", { name: "Create account" }));
    await user.type(screen.getByLabelText("Email"), "new@example.com");
    await user.type(screen.getByLabelText("Password"), "secret123");
    await user.click(submitButton("Create account"));
    expect(screen.getByRole("alert")).toHaveTextContent(/agree to the terms/i);
    expect(mocks.auth.signUp).not.toHaveBeenCalled();

    await user.click(screen.getByRole("checkbox", { name: /agree to the terms/i }));
    await user.click(submitButton("Create account"));

    expect(mocks.auth.signUp).toHaveBeenCalledWith(expect.objectContaining({
      options: expect.objectContaining({
        data: { legal_acceptance: { accepted: true, terms_version: TERMS_VERSION, privacy_version: PRIVACY_VERSION } },
      }),
    }));
    expect(await screen.findByText(/we sent a confirmation link to new@example.com/i)).toBeInTheDocument();
  });

  it("leaves registration in the form when Supabase refuses to create an account", async () => {
    mocks.auth.signUp.mockResolvedValue({
      data: { session: null, user: null },
      error: { code: "unexpected_failure", message: "Database error saving new user" },
    });
    const user = userEvent.setup();
    renderWithLanguage(<AuthForm initialMode="signUp" />);

    await user.type(screen.getByLabelText("Email"), "new@example.com");
    await user.type(screen.getByLabelText("Password"), "secret123");
    await user.click(screen.getByRole("checkbox", { name: /agree to the terms/i }));
    await user.click(submitButton("Create account"));

    expect(await screen.findByRole("alert")).toBeVisible();
    expect(screen.queryByText(/we sent a confirmation link/i)).not.toBeInTheDocument();
    expect(screen.getByLabelText("Email")).toHaveValue("new@example.com");
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
});

describe("AddMachineWizard (VEN-16)", () => {
  it("validates both steps and saves a machine with 3 parsed slots", async () => {
    mocks.createMachineWithSlots.mockResolvedValue("machine-1");
    const onSaved = vi.fn();
    const user = userEvent.setup();
    renderWithLanguage(
      <AddMachineWizard ownerId="owner-1" existingMachineCount={0} onSaved={onSaved} />,
    );

    // Step 1 — empty details are blocked.
    await user.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.getByText("Enter a machine name.")).toBeInTheDocument();

    await user.type(screen.getByLabelText("Machine name"), "UiTM FSKM drinks");
    await user.type(screen.getByLabelText("Location"), "Block A lobby");
    await user.click(screen.getByRole("button", { name: "Next" }));

    // Step 2 — empty slots are blocked.
    await user.click(screen.getByRole("button", { name: "Save machine" }));
    expect(screen.getByRole("alert")).toHaveTextContent(/fix the highlighted fields/i);
    expect(mocks.createMachineWithSlots).not.toHaveBeenCalled();

    const products = screen.getAllByLabelText("Product name");
    const stocks = screen.getAllByLabelText("Stock now (units)");
    const costs = screen.getAllByLabelText("Buy price (RM)");
    const prices = screen.getAllByLabelText("Sell price (RM)");
    const names = ["Iced Coffee", "Mineral Water", "Choc Wafer"];
    for (let i = 0; i < 3; i += 1) {
      await user.type(products[i], names[i]);
      await user.type(stocks[i], "4");
      await user.type(costs[i], "1.80");
      await user.type(prices[i], "3.50");
    }
    await user.click(screen.getByRole("button", { name: "Save machine" }));

    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    expect(mocks.createMachineWithSlots).toHaveBeenCalledWith(
      "owner-1",
      expect.objectContaining({
        name: "UiTM FSKM drinks",
        location_name: "Block A lobby",
        slots: expect.arrayContaining([
          expect.objectContaining({
            selection_code: "A1",
            product_name: "Iced Coffee",
            capacity: 10,
            current_stock: 4,
            wholesale_cost_rm: 1.8,
            retail_price_rm: 3.5,
          }),
        ]),
      }),
      0,
    );
  });

  it("rejects stock above capacity and duplicate slot codes", async () => {
    const user = userEvent.setup();
    renderWithLanguage(
      <AddMachineWizard ownerId="owner-1" existingMachineCount={0} onSaved={vi.fn()} />,
    );
    await user.type(screen.getByLabelText("Machine name"), "Test");
    await user.type(screen.getByLabelText("Location"), "Shah Alam");
    await user.click(screen.getByRole("button", { name: "Next" }));

    const codes = screen.getAllByLabelText("Slot code");
    await user.clear(codes[1]);
    await user.type(codes[1], "a1");
    await user.type(screen.getAllByLabelText("Stock now (units)")[0], "25");
    await user.click(screen.getByRole("button", { name: "Save machine" }));

    expect(screen.getAllByText("Each slot needs a different code.")).toHaveLength(2);
    expect(screen.getAllByText(/whole number from 0 up to the capacity/i).length).toBeGreaterThan(0);
  });

  it("warns when the sell price is below the buy price but still lets the owner save", async () => {
    mocks.createMachineWithSlots.mockResolvedValue("machine-1");
    const onSaved = vi.fn();
    const user = userEvent.setup();
    renderWithLanguage(
      <AddMachineWizard ownerId="owner-1" existingMachineCount={0} onSaved={onSaved} />,
    );
    await user.type(screen.getByLabelText("Machine name"), "Test");
    await user.type(screen.getByLabelText("Location"), "Shah Alam");
    await user.click(screen.getByRole("button", { name: "Next" }));

    const products = screen.getAllByLabelText("Product name");
    const stocks = screen.getAllByLabelText("Stock now (units)");
    const costs = screen.getAllByLabelText("Buy price (RM)");
    const prices = screen.getAllByLabelText("Sell price (RM)");
    for (let i = 0; i < 3; i += 1) {
      await user.type(products[i], `Item ${i + 1}`);
      await user.type(stocks[i], "4");
      await user.type(costs[i], "2.00");
      await user.type(prices[i], "3.00");
    }
    expect(screen.queryByText(/lower than your buy price/i)).not.toBeInTheDocument();

    // Same price as cost is not a loss, so no warning yet.
    await user.clear(prices[0]);
    await user.type(prices[0], "2.00");
    expect(screen.queryByText(/lower than your buy price/i)).not.toBeInTheDocument();

    // Below cost shows the warning, linked to the price field.
    await user.clear(prices[0]);
    await user.type(prices[0], "1.70");
    const warning = screen.getByText(/lose RM 0\.30 on each item sold/i);
    expect(warning).toBeInTheDocument();
    expect(prices[0].getAttribute("aria-describedby")).toContain(warning.closest("p")?.id);
    expect(prices[0]).toHaveAttribute("aria-invalid", "false");

    // It is a warning, not an error: saving still works.
    await user.click(screen.getByRole("button", { name: "Save machine" }));
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));

    // Fixing the price removes the warning.
    await user.clear(prices[0]);
    await user.type(prices[0], "2.50");
    expect(screen.queryByText(/lower than your buy price/i)).not.toBeInTheDocument();
  });
});

describe("MachinesPage (VEN-16)", () => {
  it("asks signed-out visitors to sign in instead of loading data", async () => {
    renderWithLanguage(<MachinesPage />);

    expect(
      await screen.findByRole("heading", { name: /sign in to see your machines/i }),
    ).toBeInTheDocument();
    expect(mocks.listOwnerMachines).not.toHaveBeenCalled();
  });

  it("shows the Add Machine wizard to a signed-in owner with no machines", async () => {
    mocks.auth.getSession.mockResolvedValue({
      data: { session: { user: { id: "owner-1", email: "owner@example.com" } } },
    });
    mocks.listOwnerMachines.mockResolvedValue([]);
    renderWithLanguage(<MachinesPage />);

    expect(
      await screen.findByRole("heading", { name: /add your first machine/i }),
    ).toBeInTheDocument();
    expect(mocks.listOwnerMachines).toHaveBeenCalledTimes(1);
  });
});

function makeSlot(overrides: Partial<SlotRow>): SlotRow {
  return {
    id: "slot-1",
    machine_id: "machine-1",
    selection_code: "A1",
    sku_code: "SKU-ICED-COFFEE",
    product_name: "Iced Coffee",
    category: "coffee_tea",
    capacity: 10,
    current_stock: 5,
    wholesale_cost_rm: 2.1,
    retail_price_rm: 4.5,
    empty_earlier_flag: false,
    ...overrides,
  };
}

describe("Add item to a machine the owner already has", () => {
  const existingMachine: MachineWithSlots = {
    id: "machine-1",
    machine_code: "VM-01",
    name: "HEP FSKM",
    location_name: "Block CS1, FSKM, UiTM Shah Alam",
    district: "Shah Alam",
    status: "active",
    created_at: "2026-12-01T00:00:00Z",
    stock_checked_at: new Date().toISOString(),
    slots: [
      makeSlot({ id: "slot-1", selection_code: "A1", product_name: "Sprite" }),
      makeSlot({ id: "slot-2", selection_code: "A2", product_name: "Boh" }),
      makeSlot({ id: "slot-3", selection_code: "A3", product_name: "Lasagna" }),
    ],
  };

  async function openAddItemForm() {
    mocks.auth.getSession.mockResolvedValue({
      data: { session: { user: { id: "owner-1", email: "owner@example.com" } } },
    });
    mocks.listOwnerMachines.mockResolvedValue([existingMachine]);
    mocks.listOpenHealthIssues.mockResolvedValue([]);
    const user = userEvent.setup();
    renderWithLanguage(<MachinesPage />);
    await user.click(await screen.findByRole("button", { name: "Add item" }));
    return user;
  }

  it("opens Add another machine at the top, above the machine cards, and returns focus on Cancel", async () => {
    mocks.auth.getSession.mockResolvedValue({
      data: { session: { user: { id: "owner-1", email: "owner@example.com" } } },
    });
    mocks.listOwnerMachines.mockResolvedValue([existingMachine]);
    mocks.listOpenHealthIssues.mockResolvedValue([]);
    const user = userEvent.setup();
    renderWithLanguage(<MachinesPage />);

    await user.click(await screen.findByRole("button", { name: "Add another machine" }));
    const form = screen.getByRole("region", { name: "Add another machine" });
    expect(form).toHaveFocus();
    const firstMachine = screen.getByRole("heading", { name: "HEP FSKM" });
    // The form comes before the first machine card on the page.
    expect(form.compareDocumentPosition(firstMachine) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    await user.click(within(form).getByRole("button", { name: "Cancel" }));
    expect(screen.getByRole("button", { name: "Add another machine" })).toHaveFocus();
  });

  it("suggests the next slot code, warns below cost, saves and shows the new item in the grid", async () => {
    const user = await openAddItemForm();
    expect(screen.getByRole("heading", { name: "Add a new item" })).toHaveFocus();
    expect(screen.getByRole("button", { name: "Add item" })).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByLabelText("Slot code")).toHaveValue("A4");

    await user.type(screen.getByLabelText("Product name"), "Milo");
    await user.type(screen.getByLabelText("Stock now (units)"), "6");
    await user.type(screen.getByLabelText("Buy price (RM)"), "2.50");
    await user.type(screen.getByLabelText("Sell price (RM)"), "2.00");
    expect(screen.getByText(/lose RM 0\.50 on each item sold/i)).toBeInTheDocument();

    mocks.addSlotToMachine.mockResolvedValue(
      makeSlot({
        id: "slot-4",
        selection_code: "A4",
        product_name: "Milo",
        current_stock: 6,
        wholesale_cost_rm: 2.5,
        retail_price_rm: 2,
      }),
    );
    await user.click(screen.getByRole("button", { name: "Save item" }));

    expect(mocks.addSlotToMachine).toHaveBeenCalledWith(
      "owner-1",
      "machine-1",
      expect.objectContaining({
        selection_code: "A4",
        product_name: "Milo",
        capacity: 10,
        current_stock: 6,
        wholesale_cost_rm: 2.5,
        retail_price_rm: 2,
      }),
    );
    expect(await screen.findByText("Milo added to slot A4.")).toBeInTheDocument();
    expect(screen.getByText("Milo")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add item" })).toHaveFocus();
    expect(screen.getByRole("button", { name: "Add item" })).toHaveAttribute("aria-expanded", "false");
    // No full reload: the new slot is added in place.
    expect(mocks.listOwnerMachines).toHaveBeenCalledTimes(1);
  });

  it("blocks a slot code the machine already uses, before and after saving", async () => {
    const user = await openAddItemForm();
    const code = screen.getByLabelText("Slot code");
    await user.clear(code);
    await user.type(code, "a2");
    await user.type(screen.getByLabelText("Product name"), "Milo");
    await user.type(screen.getByLabelText("Stock now (units)"), "6");
    await user.type(screen.getByLabelText("Buy price (RM)"), "2.00");
    await user.type(screen.getByLabelText("Sell price (RM)"), "3.00");
    await user.click(screen.getByRole("button", { name: "Save item" }));

    expect(screen.getByText("Each slot needs a different code.")).toBeInTheDocument();
    expect(mocks.addSlotToMachine).not.toHaveBeenCalled();

    // If the database still finds a clash (e.g. added on another phone), explain it the same way.
    const { DuplicateSlotCodeError } = await import("../lib/supabase");
    mocks.addSlotToMachine.mockRejectedValue(new DuplicateSlotCodeError());
    await user.clear(code);
    await user.type(code, "A9");
    await user.click(screen.getByRole("button", { name: "Save item" }));
    expect(await screen.findByText("Each slot needs a different code.")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Add a new item" })).toBeInTheDocument();
  });

  it("keeps the form open with a friendly message when saving fails, and Cancel closes it", async () => {
    const user = await openAddItemForm();
    await user.type(screen.getByLabelText("Product name"), "Milo");
    await user.type(screen.getByLabelText("Stock now (units)"), "6");
    await user.type(screen.getByLabelText("Buy price (RM)"), "2.00");
    await user.type(screen.getByLabelText("Sell price (RM)"), "3.00");
    mocks.addSlotToMachine.mockRejectedValue(new Error("network down"));
    await user.click(screen.getByRole("button", { name: "Save item" }));

    expect(await screen.findByText(/couldn't add this item/i)).toBeInTheDocument();
    expect(screen.queryByText("network down")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("heading", { name: "Add a new item" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add item" })).toHaveFocus();
  });
});

describe("Slot status (VEN-20)", () => {
  it("classifies empty, low (<= 30%) and healthy slots", () => {
    expect(getSlotStatus(0, 10)).toBe("empty");
    expect(getSlotStatus(3, 10)).toBe("low");
    expect(getSlotStatus(4, 10)).toBe("healthy");
  });
});

describe("SlotGrid (VEN-20)", () => {
  it("updates counts with - / +, flags an early empty slot and saves only the changes", async () => {
    mocks.saveStockUpdate.mockResolvedValue(undefined);
    const coffee = makeSlot({});
    const water = makeSlot({
      id: "slot-2",
      selection_code: "A2",
      sku_code: "SKU-WATER",
      product_name: "Mineral Water",
      current_stock: 8,
    });
    const user = userEvent.setup();
    renderWithLanguage(<SlotGrid ownerId="owner-1" machineId="machine-1" slots={[coffee, water]} />);

    expect(screen.getByRole("button", { name: "Save stock update" })).toBeDisabled();

    // Coffee sold 3 (5 → 2) and ran empty earlier.
    const remove = screen.getByRole("button", { name: "Remove one Iced Coffee" });
    await user.click(remove);
    await user.click(remove);
    await user.click(remove);
    await user.click(screen.getAllByLabelText("Ran empty earlier?")[0]);
    expect(screen.getAllByText("Low").length).toBeGreaterThan(0);
    expect(screen.getByText("1 slot(s) changed")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Save stock update" }));

    await waitFor(() => expect(mocks.saveStockUpdate).toHaveBeenCalledTimes(1));
    expect(mocks.saveStockUpdate).toHaveBeenCalledWith("owner-1", "machine-1", [
      { slot: coffee, newStock: 2, emptyEarlier: true },
    ]);
    expect(await screen.findByText("Stock saved.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save stock update" })).toBeDisabled();
  });

  it("shows Bahasa Melayu labels for the grid", () => {
    render(
      <LanguageProvider initialLanguage="ms">
        <SlotGrid
          ownerId="owner-1"
          machineId="machine-1"
          slots={[makeSlot({ current_stock: 0 }), makeSlot({ id: "slot-2", current_stock: 9 })]}
        />
      </LanguageProvider>,
    );
    expect(screen.getByText("Habis")).toBeInTheDocument();
    expect(screen.getByText("Cukup")).toBeInTheDocument();
    expect(screen.getAllByLabelText("Habis awal tadi?")).toHaveLength(2);
    expect(screen.getByRole("button", { name: "Simpan stok" })).toBeDisabled();
  });

  it("stops at 0 and at capacity", () => {
    renderWithLanguage(
      <SlotGrid
        ownerId="owner-1"
        machineId="machine-1"
        slots={[
          makeSlot({ current_stock: 0 }),
          makeSlot({ id: "slot-2", product_name: "Teh Botol", current_stock: 10 }),
        ]}
      />,
    );
    expect(screen.getByRole("button", { name: "Remove one Iced Coffee" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Add one Teh Botol" })).toBeDisabled();
    expect(screen.getByText("Empty")).toBeInTheDocument();
  });

  it("fills a slot to full in one tap and updates the slot summary", async () => {
    const user = userEvent.setup();
    renderWithLanguage(
      <SlotGrid
        ownerId="owner-1"
        machineId="machine-1"
        slots={[
          makeSlot({ current_stock: 0 }),
          makeSlot({ id: "slot-2", product_name: "Teh Botol", current_stock: 10 }),
        ]}
      />,
    );
    const summary = screen.getByRole("list", { name: "Slots right now" });
    expect(summary).toHaveTextContent("1 Empty");
    // Already full: nothing to fill.
    expect(screen.getByRole("button", { name: "Fill Teh Botol to full" })).toBeDisabled();

    await user.click(screen.getByRole("button", { name: "Fill Iced Coffee to full" }));

    expect(summary).toHaveTextContent("0 Empty");
    expect(summary).toHaveTextContent("2 Healthy");
    expect(screen.getByRole("button", { name: "Fill Iced Coffee to full" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Save stock update" })).toBeEnabled();
  });
});

describe("QuickHealthReport (VEN-20)", () => {
  it("saves a 1-tap report, blocks duplicates and lets the owner mark it fixed", async () => {
    mocks.listOpenHealthIssues.mockResolvedValue([]);
    mocks.reportHealthIssue.mockResolvedValue({
      id: "issue-1",
      machine_id: "machine-1",
      issue_type: "cooling",
      severity: "moderate",
      status: "open",
      description: "Fridge feels warm (owner 1-tap report)",
      reported_at: "2026-12-02T03:00:00Z",
    });
    mocks.resolveHealthIssue.mockResolvedValue(undefined);
    const user = userEvent.setup();
    renderWithLanguage(<QuickHealthReport ownerId="owner-1" machineId="machine-1" />);

    expect(await screen.findByText("No open problems.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /^warm fridge/i }));

    expect(mocks.reportHealthIssue).toHaveBeenCalledWith("owner-1", "machine-1", "cooling");
    expect(await screen.findByText("Warm fridge reported.")).toBeInTheDocument();
    // On the list now ("You reported"), so it is no longer offered as a new report.
    expect(screen.getByText(/^You reported · /)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^warm fridge/i })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Mark Warm fridge as fixed" }));
    expect(mocks.resolveHealthIssue).toHaveBeenCalledWith("issue-1");
    expect(await screen.findByText("No open problems.")).toBeInTheDocument();
  });
});

function renderAppAt(path: string) {
  // Home calls the backend health check; keep tests offline.
  vi.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("offline in tests"));
  return render(
    <LanguageProvider>
      <MemoryRouter initialEntries={[path]}>
        <AppRoutes />
      </MemoryRouter>
    </LanguageProvider>,
  );
}

describe("Login page and guest entry points (VEN-16 fix)", () => {
  it("shows a dedicated sign-in page at /login without a duplicate header button", async () => {
    renderAppAt("/login");

    expect(
      await screen.findByRole("heading", { name: "Sign in to VendraLoop" }),
    ).toBeInTheDocument();
    expect(await screen.findByLabelText("Email")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Sign in", pressed: true })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Sign in" })).not.toBeInTheDocument();
  });

  it("describes account-level access on the sign-in page in both languages", async () => {
    const user = userEvent.setup();
    renderAppAt("/login");

    expect(await screen.findByText("Save your machines and stock counts in one place. Your business records are protected by account-level access controls.")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Bahasa Melayu" }));
    expect(await screen.findByText("Simpan mesin dan kiraan stok anda di satu tempat. Rekod perniagaan anda dilindungi melalui kawalan akses pada peringkat akaun.")).toBeVisible();
  });

  it("opens the Create account tab from /login?mode=signup", async () => {
    renderAppAt("/login?mode=signup");

    expect(
      await screen.findByRole("button", { name: "Create account", pressed: true }),
    ).toBeInTheDocument();
    expect(screen.getByText("At least 6 characters.")).toBeInTheDocument();
  });

  it("gives guests Sign in links in the header and on the Home account card", async () => {
    renderAppAt("/");

    await waitFor(() =>
      expect(screen.getAllByRole("link", { name: "Sign in" }).length).toBe(2),
    );
    for (const link of screen.getAllByRole("link", { name: "Sign in" })) {
      expect(link).toHaveAttribute("href", "/login");
    }
    expect(screen.getByRole("link", { name: "Create account" })).toHaveAttribute(
      "href",
      "/login?mode=signup",
    );
  });

  it("sends a signed-in owner from /login straight to their machines", async () => {
    mocks.auth.getSession.mockResolvedValue({
      data: { session: { user: { id: "owner-1", email: "owner@example.com" } } },
    });
    mocks.listOwnerMachines.mockResolvedValue([]);
    renderAppAt("/login");

    expect(
      await screen.findByRole("heading", { name: "Your vending machines" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Sign in" })).not.toBeInTheDocument();
  });

  it("checks the server receipt before a signed-in owner can load a direct Machines link", async () => {
    const user = userEvent.setup();
    const legalStatus = {
      terms_version: TERMS_VERSION, privacy_version: PRIVACY_VERSION, training_version: TRAINING_VERSION,
      is_demo: false, training_allowed: false,
    };
    mocks.auth.getSession.mockResolvedValue({
      data: { session: { user: { id: "owner-1", email: "owner@example.com" } } },
    });
    mocks.listOwnerMachines.mockResolvedValue([]);
    mocks.rpc
      .mockResolvedValueOnce({ data: { ...legalStatus, accepted_at: null }, error: null })
      .mockResolvedValueOnce({ data: { ...legalStatus, accepted_at: "2026-12-07T00:00:00Z" }, error: null });
    renderAppAt("/machines");

    const dialog = await screen.findByRole("dialog", { name: "Updated Terms of Use and Privacy Policy" });
    const agree = within(dialog).getByRole("button", { name: "Agree and continue" });
    expect(mocks.rpc).toHaveBeenCalledWith("get_legal_status");
    expect(agree).toBeDisabled();
    expect(mocks.listOwnerMachines).not.toHaveBeenCalled();

    await user.click(within(dialog).getByRole("checkbox", { name: /agree to the terms/i }));
    await user.click(agree);

    expect(mocks.rpc).toHaveBeenCalledWith("accept_legal_documents", {
      p_terms_version: TERMS_VERSION, p_privacy_version: PRIVACY_VERSION,
    });
    expect(await screen.findByRole("heading", { name: "Your vending machines" })).toBeInTheDocument();
    await waitFor(() => expect(mocks.listOwnerMachines).toHaveBeenCalled());
  });
});

function makeDecision(overrides: Partial<SlotDecision>): SlotDecision {
  return {
    sku_code: "SKU-A",
    product_name: "Product A",
    category: "coffee_tea",
    current_stock: 2,
    capacity: 10,
    pred_daily_p50: 3,
    pred_daily_p80: 4,
    pred_daily_p90: 5,
    target_service_alpha: 0.8,
    target_horizon_demand: 8,
    stockout_probability: 0.6,
    expected_stockout_regret_rm: 5,
    recommended_restock_qty: 6,
    days_to_stockout: 1,
    censoring_adjusted: false,
    slot_inference_mode: "cold_start_prior",
    ...overrides,
  };
}

const ownerMachine: MachineWithSlots = {
  id: "11111111-1111-1111-1111-111111111111",
  machine_code: "VM-01",
  name: "UiTM FSKM Machine",
  location_name: "UiTM Shah Alam",
  district: "Shah Alam",
  status: "active",
  // Added on 1 Dec (local time), so on 3 Dec there are 2 full past days of history.
  created_at: new Date(2026, 11, 1, 9, 0).toISOString(),
  stock_checked_at: new Date().toISOString(),
  slots: [
    makeSlot({
      id: "s1",
      sku_code: "SKU-ICED-COFFEE",
      product_name: "Iced Coffee",
      current_stock: 1,
      empty_earlier_flag: true,
    }),
    makeSlot({
      id: "s2",
      sku_code: "SKU-CHIPS",
      product_name: "Chips",
      category: "ambient_snack",
      current_stock: 8,
    }),
  ],
};

function makePlan(overrides: Partial<MachineDecisionSignal>): MachineDecisionSignal {
  return {
    machine_id: ownerMachine.id,
    machine_name: ownerMachine.name,
    model_version: "test",
    inference_mode: "cold_start_prior",
    artefacts_loaded: false,
    horizon_days: 2,
    next_best_visit_date: "2026-12-04",
    visit_urgency: "high",
    total_stockout_regret_rm: 12.5,
    total_recommended_units: 11,
    estimated_restock_cost_rm: 23.1,
    estimated_gross_profit_rm: 26.4,
    slot_decisions: [
      makeDecision({
        sku_code: "SKU-CHIPS",
        product_name: "Chips",
        category: "ambient_snack",
        recommended_restock_qty: 2,
        days_to_stockout: 2.5,
      }),
      makeDecision({
        sku_code: "SKU-ICED-COFFEE",
        product_name: "Iced Coffee",
        recommended_restock_qty: 9,
        days_to_stockout: 0.8,
        censoring_adjusted: true,
      }),
    ],
    prediction_log_id: "log-1",
    inference_latency_ms: 4,
    notice: "",
    ...overrides,
  };
}

function signInOwner(): void {
  mocks.auth.getSession.mockResolvedValue({
    data: { session: { user: { id: "owner-1", email: "owner@example.com" } } },
  });
}

describe("NextVisitCard (VEN-26)", () => {
  it("shows the live next visit, RM cost and profit, what to bring first and open problems", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 11, 3, 7, 30) });
    signInOwner();
    mocks.listOwnerMachines.mockResolvedValue([ownerMachine]);
    mocks.listOpenHealthIssues.mockResolvedValue([
      {
        id: "i1",
        machine_id: ownerMachine.id,
        issue_type: "cooling",
        severity: "medium",
        status: "open",
        description: "",
        reported_at: "2026-12-03T00:00:00Z",
      },
    ]);
    mocks.listRecentSales.mockResolvedValue([
      { slot_id: "s1", units_sold: 3, sold_at: new Date(2026, 11, 2, 12, 0).toISOString() },
      // Today's sale is left out: the day is not over yet.
      { slot_id: "s1", units_sold: 5, sold_at: new Date(2026, 11, 3, 7, 0).toISOString() },
    ]);
    mocks.fetchDecisionRecommendation.mockResolvedValue(makePlan({}));
    renderWithLanguage(<NextVisitCard />);

    expect(await screen.findByText("Tomorrow")).toBeInTheDocument();
    vi.useRealTimers();
    expect(screen.getByRole("heading", { name: "Next visit" })).toBeInTheDocument();
    expect(screen.getByText("Visit tomorrow")).toBeInTheDocument();
    expect(screen.getByText("Restock cost")).toBeInTheDocument();
    expect(screen.getByText("RM 23.10")).toBeInTheDocument();
    expect(screen.getByText("Expected profit")).toBeInTheDocument();
    expect(screen.getByText("RM 26.40")).toBeInTheDocument();
    expect(screen.getByText("Sold out earlier:")).toBeInTheDocument();
    expect(screen.getByText(/Iced Coffee ran empty before your last count/)).toBeInTheDocument();
    expect(screen.getByText(/This estimate uses what this machine sold recently/)).toBeInTheDocument();
    expect(screen.getByText("Fix on this visit: Warm fridge")).toBeInTheDocument();

    // The slot that runs out first is listed first.
    const items = screen.getAllByText(/^Bring \d+$/).map((el) => el.textContent);
    expect(items).toEqual(["Bring 9", "Bring 2"]);

    // Real machine data is sent, dated by the owner's local day (not the server's UTC day).
    const request = mocks.fetchDecisionRecommendation.mock.calls[0][0];
    expect(request).toMatchObject({
      machine_id: ownerMachine.id,
      owner_id: "owner-1",
      reference_date: "2026-12-03",
      horizon_days: 2,
    });
    expect(request.slots[0]).toMatchObject({
      sku_code: "SKU-ICED-COFFEE",
      current_stock: 1,
      capacity: 10,
      empty_earlier_flag: true,
      history_days: 2,
      recent_daily_sales: [0, 3],
      observed_daily_sales_mean: 1.5,
    });
    // A slot with no sale on those days counts as 0 sold once the owner has recorded sales.
    expect(request.slots[1]).toMatchObject({ history_days: 2, recent_daily_sales: [0, 0] });
  });

  it("shows a friendly error with Try again, then loads on retry", async () => {
    const user = userEvent.setup();
    signInOwner();
    mocks.listOwnerMachines.mockResolvedValue([ownerMachine]);
    mocks.listOpenHealthIssues.mockResolvedValue([]);
    mocks.listRecentSales.mockResolvedValue([]);
    mocks.fetchDecisionRecommendation
      .mockRejectedValueOnce(new Error("timeout"))
      .mockResolvedValueOnce(
        makePlan({ visit_urgency: "low", total_recommended_units: 0, slot_decisions: [] }),
      );
    renderWithLanguage(<NextVisitCard />);

    expect(await screen.findByText(/couldn't work out your next visit/i)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Try again" }));

    expect(await screen.findByText("No rush")).toBeInTheDocument();
    expect(screen.getByText("All slots have enough stock for now.")).toBeInTheDocument();
  });

  it("asks an owner with no machines to add one, without calling the server", async () => {
    signInOwner();
    mocks.listOwnerMachines.mockResolvedValue([]);
    renderWithLanguage(<NextVisitCard />);

    expect(await screen.findByRole("link", { name: "Add my machine" })).toHaveAttribute(
      "href",
      "/machines",
    );
    expect(mocks.fetchDecisionRecommendation).not.toHaveBeenCalled();
  });

  it("shows nothing to guests", async () => {
    renderWithLanguage(<NextVisitCard />);

    await waitFor(() => expect(mocks.auth.getSession).toHaveBeenCalled());
    expect(screen.queryByRole("heading", { name: "Next visit" })).not.toBeInTheDocument();
    expect(mocks.listOwnerMachines).not.toHaveBeenCalled();
  });

  it("formats visit dates as Today / Tomorrow / a short date and picks urgent items", () => {
    const now = new Date(2026, 11, 3, 23, 50);
    const labels = { today: "Today", tomorrow: "Tomorrow" };
    expect(localDateString(now)).toBe("2026-12-03");
    expect(formatVisitDate("2026-12-03", "en-MY", labels, now)).toBe("Today");
    expect(formatVisitDate("2026-12-04", "en-MY", labels, now)).toBe("Tomorrow");
    expect(formatVisitDate("2026-12-06", "en-MY", labels, now)).toMatch(/6 Dec/);

    const picked = pickUrgentItems([
      makeDecision({ sku_code: "A", recommended_restock_qty: 0, days_to_stockout: 0 }),
      makeDecision({ sku_code: "B", days_to_stockout: 3 }),
      makeDecision({ sku_code: "C", days_to_stockout: 0.5 }),
      makeDecision({ sku_code: "D", days_to_stockout: 1 }),
      makeDecision({ sku_code: "E", days_to_stockout: 2 }),
    ]);
    expect(picked.map((item) => item.sku_code)).toEqual(["C", "D", "E"]);
  });

  it("sends no sales history until the owner has recorded a sale", () => {
    const now = new Date(2026, 11, 3, 10, 0);
    const createdAt = new Date(2026, 10, 1, 9, 0).toISOString(); // over 14 days ago

    expect(summariseSales(createdAt, [], now).historyDays).toBe(0);

    const history = summariseSales(
      createdAt,
      [{ slot_id: "s1", units_sold: 4, sold_at: new Date(2026, 11, 2, 18, 0).toISOString() }],
      now,
    );
    expect(history.historyDays).toBe(14);
    expect(history.dailyBySlot.get("s1")?.at(-1)).toBe(4);
  });

  it("opens Home for a guest with Sign in and no sample estimate when there is no demo account", async () => {
    renderAppAt("/");

    expect(await screen.findByRole("heading", { name: "How it works" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Try a demo" })).not.toBeInTheDocument();
    expect(screen.queryByText("Test a restock estimate")).not.toBeInTheDocument();
    // The signed-in Next visit card (a level-2 heading) is not shown; the guide's
    // "Next visit" tool card (level 3) only explains it.
    expect(screen.queryByRole("heading", { level: 2, name: "Next visit" })).not.toBeInTheDocument();
    expect(screen.getByRole("region", { name: "What VendraLoop does for you" })).toBeInTheDocument();
  });
});

describe("ShoppingPage (VEN-29)", () => {
  function mockLivePlan(): void {
    signInOwner();
    mocks.listOwnerMachines.mockResolvedValue([ownerMachine]);
    mocks.listOpenHealthIssues.mockResolvedValue([]);
    mocks.listRecentSales.mockResolvedValue([]);
    mocks.fetchDecisionRecommendation.mockResolvedValue(makePlan({}));
  }

  beforeEach(() => {
    // A fresh in-memory localStorage per test (some Node versions don't provide one).
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => store.set(key, value),
      removeItem: (key: string) => store.delete(key),
      clear: () => store.clear(),
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("asks guests to sign in instead of loading data", async () => {
    renderWithLanguage(<ShoppingPage />);

    expect(
      await screen.findByRole("heading", { name: "Sign in to see your shopping list" }),
    ).toBeInTheDocument();
    expect(mocks.listOwnerMachines).not.toHaveBeenCalled();
  });

  it("groups items into cartons with RM cost vs. profit, most urgent first", async () => {
    mockLivePlan();
    renderWithLanguage(<ShoppingPage />);

    expect(await screen.findByRole("heading", { name: "What to buy" })).toBeInTheDocument();
    expect(screen.getByText("9 pcs · buy 1 carton(s) of 24")).toBeInTheDocument();
    expect(screen.getByText("2 pcs · buy 1 carton(s) of 20")).toBeInTheDocument();
    // 24 x RM 2.10 + 20 x RM 2.10 at the wholesaler; profit 11 x (RM 4.50 - RM 2.10).
    expect(screen.getByText("RM 92.40")).toBeInTheDocument();
    expect(screen.getByText("RM 26.40")).toBeInTheDocument();

    const names = screen
      .getAllByRole("listitem")
      .map((row) => row.querySelector("p")?.textContent)
      .filter(Boolean);
    expect(names.slice(0, 2)).toEqual(["Iced Coffee", "Chips"]);
  });

  it("lets the owner tick Bought / Packed and remembers it", async () => {
    const user = userEvent.setup();
    mockLivePlan();
    const { unmount } = renderWithLanguage(<ShoppingPage />);

    const packed = await screen.findByRole("checkbox", { name: "Packed Iced Coffee" });
    await user.click(screen.getByRole("checkbox", { name: "Bought Iced Coffee" }));
    await user.click(packed);
    expect(packed).toBeChecked();
    expect(screen.getByText("1 of 2 packed")).toBeInTheDocument();

    unmount();
    renderWithLanguage(<ShoppingPage />);
    expect(await screen.findByRole("checkbox", { name: "Packed Iced Coffee" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Packed Chips" })).not.toBeChecked();
  });

  it("says everything is packed only once every item is ticked Packed", async () => {
    const user = userEvent.setup();
    window.localStorage.clear();
    mockLivePlan();
    renderWithLanguage(<ShoppingPage />);

    await user.click(await screen.findByRole("checkbox", { name: "Packed Iced Coffee" }));
    expect(screen.queryByText("Everything is packed. Have a safe trip!")).not.toBeInTheDocument();

    await user.click(screen.getByRole("checkbox", { name: "Packed Chips" }));
    expect(screen.getByRole("status")).toHaveTextContent("Everything is packed. Have a safe trip!");
  });

  it("shares a Bahasa Melayu list to WhatsApp and copies the same text", async () => {
    const user = userEvent.setup();
    mockLivePlan();
    render(
      <LanguageProvider initialLanguage="ms">
        <MemoryRouter>
          <ShoppingPage />
        </MemoryRouter>
      </LanguageProvider>,
    );

    const share = await screen.findByRole("link", { name: "Kongsi ke WhatsApp" });
    const href = share.getAttribute("href") ?? "";
    expect(href.startsWith("https://wa.me/?text=")).toBe(true);
    const message = decodeURIComponent(href.replace("https://wa.me/?text=", ""));
    expect(message).toContain("*Senarai tambah stok*");
    expect(message).toContain("1. Iced Coffee – 9 biji (1 karton, 24 sekarton)");
    expect(message).toContain("2. Chips – 2 biji (1 karton, 20 sekarton)");
    expect(message).toContain("Jumlah: 2 karton, lebih kurang RM 92.40");
    expect(message).toContain("Anggaran untung: RM 26.40");

    await user.click(screen.getByRole("button", { name: "Salin teks" }));
    expect(await screen.findByText(/dah disalin/i)).toBeInTheDocument();
    expect(await navigator.clipboard.readText()).toBe(message);
  });

  it("shows slow sellers as separate tips", async () => {
    signInOwner();
    mocks.listOwnerMachines.mockResolvedValue([ownerMachine]);
    mocks.listOpenHealthIssues.mockResolvedValue([]);
    mocks.listRecentSales.mockResolvedValue([]);
    mocks.fetchDecisionRecommendation.mockResolvedValue(
      makePlan({
        slot_decisions: [
          makeDecision({
            sku_code: "SKU-CHIPS",
            product_name: "Chips",
            pred_daily_p50: 0.3,
            current_stock: 8,
            capacity: 10,
            recommended_restock_qty: 0,
          }),
        ],
      }),
    );
    renderWithLanguage(<ShoppingPage />);

    expect(await screen.findByRole("heading", { name: "Slow sellers" })).toBeInTheDocument();
    expect(screen.getByText(/1 item sells less than 1 a day/)).toBeInTheDocument();
    expect(screen.getByText("Chips")).toBeInTheDocument();
    expect(screen.getByText("UiTM FSKM Machine")).toBeInTheDocument();
    expect(screen.getByText("Usually about 0.3 a day")).toBeInTheDocument();
    expect(screen.getAllByText("Nothing to buy right now. All slots have enough stock.")).toHaveLength(1);
  });
});

// ---------------------------------------------------------------------------
// VEN-31: independent checks across all Simple Mode flows (EN + BM).
// ---------------------------------------------------------------------------

/** WhatsApp wording taken from the real EN or BM dictionary. */
function whatsAppCopyFor(dictionary: TranslationDictionary["shopping"]): WhatsAppCopy {
  return {
    heading: dictionary.waHeading,
    itemLine: dictionary.waItemLine,
    totalLine: dictionary.waTotalLine,
    profitLine: dictionary.waProfitLine,
    nothingToBuy: dictionary.nothingToBuy,
  };
}

describe("Shopping maths and WhatsApp text (VEN-31)", () => {
  it("rounds cartons up only when a carton is not enough", () => {
    const exactly = buildShoppingList([
      { machine: ownerMachine, plan: makePlan({ slot_decisions: [makeDecision({ sku_code: "SKU-ICED-COFFEE", recommended_restock_qty: 24 })] }) },
    ]);
    const oneMore = buildShoppingList([
      { machine: ownerMachine, plan: makePlan({ slot_decisions: [makeDecision({ sku_code: "SKU-ICED-COFFEE", recommended_restock_qty: 25 })] }) },
    ]);

    expect(exactly.items[0]).toMatchObject({ cartons: 1, costRm: 50.4 });
    expect(oneMore.items[0]).toMatchObject({ cartons: 2, costRm: 100.8 });
  });

  it("never shows a negative profit when the sell price is below the buy price", () => {
    const loss: MachineWithSlots = {
      ...ownerMachine,
      slots: [makeSlot({ id: "s1", sku_code: "SKU-ICED-COFFEE", wholesale_cost_rm: 5, retail_price_rm: 4 })],
    };
    const list = buildShoppingList([
      { machine: loss, plan: makePlan({ slot_decisions: [makeDecision({ sku_code: "SKU-ICED-COFFEE", recommended_restock_qty: 3 })] }) },
    ]);

    expect(list.totalProfitRm).toBe(0);
  });

  it("writes the WhatsApp list in English and Bahasa Melayu with exact counts and RM total", () => {
    const list = buildShoppingList([{ machine: ownerMachine, plan: makePlan({}) }]);

    expect(buildWhatsAppText(list, whatsAppCopyFor(en.shopping), "Thu, 3 Dec")).toBe(
      [
        "*Restock list* – Thu, 3 Dec",
        "",
        "1. Iced Coffee – 9 pcs (1 carton(s) of 24)",
        "2. Chips – 2 pcs (1 carton(s) of 20)",
        "",
        "Total: 2 carton(s), about RM 92.40",
        "Expected profit: RM 26.40",
      ].join("\n"),
    );

    const bm = buildWhatsAppText(list, whatsAppCopyFor(ms.shopping), "Kha, 3 Dis");
    expect(bm).toBe(
      [
        "*Senarai tambah stok* – Kha, 3 Dis",
        "",
        "1. Iced Coffee – 9 biji (1 karton, 24 sekarton)",
        "2. Chips – 2 biji (1 karton, 20 sekarton)",
        "",
        "Jumlah: 2 karton, lebih kurang RM 92.40",
        "Anggaran untung: RM 26.40",
      ].join("\n"),
    );

    // The share link keeps every character, including "–", "*" and new lines.
    const url = buildWhatsAppUrl(bm);
    expect(url.startsWith("https://wa.me/?text=")).toBe(true);
    expect(decodeURIComponent(url.slice("https://wa.me/?text=".length))).toBe(bm);
  });

  it("shares an English list from the Restock list page", async () => {
    signInOwner();
    mocks.listOwnerMachines.mockResolvedValue([ownerMachine]);
    mocks.listOpenHealthIssues.mockResolvedValue([]);
    mocks.listRecentSales.mockResolvedValue([]);
    mocks.fetchDecisionRecommendation.mockResolvedValue(makePlan({}));
    renderWithLanguage(<ShoppingPage />);

    const share = await screen.findByRole("link", { name: "Share to WhatsApp" });
    const message = decodeURIComponent((share.getAttribute("href") ?? "").replace("https://wa.me/?text=", ""));
    expect(message).toContain("*Restock list*");
    expect(message).toContain("1. Iced Coffee – 9 pcs (1 carton(s) of 24)");
    expect(message).toContain("Total: 2 carton(s), about RM 92.40");
    expect(share).toHaveAttribute("target", "_blank");
    expect(share).toHaveAttribute("rel", "noopener noreferrer");
  });
});

describe("Slot Grid toggles (VEN-31)", () => {
  it("goes back to 'no changes' when + / - and the empty flag are undone", async () => {
    const user = userEvent.setup();
    renderWithLanguage(<SlotGrid ownerId="owner-1" machineId="machine-1" slots={[makeSlot({})]} />);
    const save = screen.getByRole("button", { name: "Save stock update" });
    const flag = screen.getByLabelText("Ran empty earlier?");

    await user.click(screen.getByRole("button", { name: "Add one Iced Coffee" }));
    expect(save).toBeEnabled();
    await user.click(screen.getByRole("button", { name: "Remove one Iced Coffee" }));
    expect(save).toBeDisabled();

    await user.click(flag);
    expect(flag).toBeChecked();
    expect(save).toBeEnabled();
    await user.click(flag);
    expect(flag).not.toBeChecked();
    expect(save).toBeDisabled();
    expect(mocks.saveStockUpdate).not.toHaveBeenCalled();
  });
});

describe("Home with a live recommendation, EN and BM (VEN-31)", () => {
  it("shows the signed-in Home with the live next visit and shortcuts, then switches to BM", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 11, 3, 9, 0) });
    const user = userEvent.setup();
    signInOwner();
    mocks.listOwnerMachines.mockResolvedValue([ownerMachine]);
    mocks.listOpenHealthIssues.mockResolvedValue([]);
    mocks.listRecentSales.mockResolvedValue([]);
    mocks.fetchDecisionRecommendation.mockResolvedValue(makePlan({}));
    renderAppAt("/");

    expect(await screen.findByRole("heading", { name: "Your machines today" })).toBeInTheDocument();
    expect(await screen.findByText("Tomorrow")).toBeInTheDocument();
    expect(screen.getByText("Visit tomorrow")).toBeInTheDocument();
    expect(screen.getByText("RM 26.40")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /update stock.*count slots/i })).toHaveAttribute("href", "/machines");
    expect(screen.getByRole("link", { name: /restock list.*share to whatsapp/i })).toHaveAttribute("href", "/shopping");
    expect(mocks.fetchDecisionRecommendation).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole("button", { name: "Bahasa Melayu" }));
    vi.useRealTimers();

    expect(document.documentElement.lang).toBe("ms");
    expect(screen.getByRole("heading", { name: "Mesin anda hari ini" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Lawatan seterusnya" })).toBeInTheDocument();
    expect(screen.getByText("Esok")).toBeInTheDocument();
    expect(screen.getByText("Pergi esok")).toBeInTheDocument();
    expect(screen.getByText("Untung dijangka")).toBeInTheDocument();
  });

  it("shows guests the bilingual welcome and labels guide examples without loading a forecast", async () => {
    const user = userEvent.setup();
    renderAppAt("/");

    // "How it works" only appears once sign-in has been checked and the visitor is a guest.
    expect(await screen.findByRole("heading", { name: "How it works" })).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Plan each machine visit with clear numbers" }),
    ).toBeInTheDocument();
    // With no demo account configured, only the guide (6 tools) and the
    // "Already have a machine app?" comparison (1) show illustrative data.
    expect(screen.queryByRole("button", { name: "Try a demo" })).not.toBeInTheDocument();
    const guide = screen.getByRole("region", { name: "What VendraLoop does for you" });
    const machineApps = screen.getByRole("region", { name: "Already have a machine app?" });
    const samples = Array.from(document.querySelectorAll('[data-sample="true"]'));
    expect(samples).toHaveLength(7);
    expect(samples.filter((sample) => guide.contains(sample))).toHaveLength(6);
    expect(samples.filter((sample) => machineApps.contains(sample))).toHaveLength(1);
    expect(mocks.fetchDecisionRecommendation).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Bahasa Melayu" }));
    expect(screen.getByRole("heading", { name: "Rancang lawatan mesin dengan mudah" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Bagaimana ia berfungsi" })).toBeInTheDocument();
  });
});

describe("Try a demo with the shared demo account", () => {
  beforeEach(() => {
    vi.stubEnv("VITE_DEMO_EMAIL", "Demo@VendraLoop.test");
    vi.stubEnv("VITE_DEMO_PASSWORD", "demo-pass-123");
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("offers the demo account only on Sign in, and fills it in without signing in until Sign in is pressed", async () => {
    mocks.auth.signInWithPassword.mockResolvedValue({ data: {}, error: null });
    const user = userEvent.setup();
    const home = renderAppAt("/");
    expect(await screen.findByRole("heading", { name: "How it works" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /demo/i })).not.toBeInTheDocument();
    home.unmount();

    renderAppAt("/login");
    await user.click(await screen.findByRole("button", { name: "Fill in the demo account" }));
    expect(screen.getByLabelText("Email")).toHaveValue("demo@vendraloop.test");
    expect(screen.getByLabelText("Password")).toHaveValue("demo-pass-123");
    expect(screen.getByText("Demo account filled in. Press Sign in to open it.")).toBeInTheDocument();
    expect(mocks.auth.signInWithPassword).not.toHaveBeenCalled();

    const submit = screen.getAllByRole("button", { name: "Sign in" }).find((button) => button.getAttribute("type") === "submit");
    if (!submit) throw new Error("Missing Sign in button");
    await user.click(submit);
    expect(mocks.auth.signInWithPassword).toHaveBeenCalledWith({
      email: "demo@vendraloop.test",
      password: "demo-pass-123",
    });
  });

  it("explains the demo account in Bahasa Melayu and drops the note once the owner types", async () => {
    const user = userEvent.setup();
    renderAppAt("/login");
    await user.click(await screen.findByRole("button", { name: "Bahasa Melayu" }));
    await user.click(screen.getByRole("button", { name: "Isi akaun demo" }));
    expect(screen.getByText("Akaun demo sudah diisi. Tekan Log masuk untuk membukanya.")).toBeInTheDocument();

    await user.type(screen.getByLabelText("E-mel"), "x");
    expect(screen.queryByText("Akaun demo sudah diisi. Tekan Log masuk untuk membukanya.")).not.toBeInTheDocument();
  });

  it("labels the demo account as sample data and leaves only on this device", async () => {
    mocks.auth.getSession.mockResolvedValue({
      data: { session: { user: { id: "demo-1", email: "demo@vendraloop.test" } } },
    });
    mocks.auth.signOut.mockResolvedValue({ error: null });
    mocks.listOwnerMachines.mockResolvedValue([]);
    const user = userEvent.setup();
    renderAppAt("/");

    expect(await screen.findByText(/you are in the demo account/i)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Leave demo" }));
    expect(mocks.auth.signOut).toHaveBeenCalledWith({ scope: "local" });
  });

  it("shows the sign-out error when Leave demo fails, and stays in the demo", async () => {
    mocks.auth.getSession.mockResolvedValue({
      data: { session: { user: { id: "demo-1", email: "demo@vendraloop.test" } } },
    });
    mocks.auth.signOut.mockResolvedValue({ error: { message: "Network error" } });
    mocks.listOwnerMachines.mockResolvedValue([]);
    const user = userEvent.setup();
    renderAppAt("/");

    await user.click(await screen.findByRole("button", { name: "Leave demo" }));
    expect(await screen.findByText("We couldn't sign you out. Please try again.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Leave demo" })).toBeEnabled();
  });

  it("shows no demo note for a real owner", async () => {
    signInOwner();
    mocks.listOwnerMachines.mockResolvedValue([]);
    renderAppAt("/");

    expect(await screen.findByRole("heading", { name: "Your machines today" })).toBeInTheDocument();
    expect(screen.queryByText(/you are in the demo account/i)).not.toBeInTheDocument();
  });
});

describe("Every English key has a Bahasa Melayu translation (VEN-31)", () => {
  it("matches EN and BM keys and leaves no BM text empty", () => {
    for (const [section, value] of Object.entries(en)) {
      const bmValue = (ms as Record<string, unknown>)[section];
      if (typeof value === "string") {
        expect(typeof bmValue, section).toBe("string");
        continue;
      }
      const bmSection = bmValue as Record<string, string>;
      expect(Object.keys(bmSection).sort(), section).toEqual(Object.keys(value).sort());
      for (const [key, text] of Object.entries(bmSection)) {
        expect(text.trim().length, `${section}.${key}`).toBeGreaterThan(0);
      }
    }
  });
});

describe("Anti-slop hygiene (VEN-31)", () => {
  const sources = import.meta.glob<string>(["../**/*.{ts,tsx}", "!../**/*.test.{ts,tsx}", "!../test/**"], {
    query: "?raw",
    import: "default",
    eager: true,
  });
  const BANNED_CODE: [string, RegExp][] = [
    ["console.log", /console\.(log|debug)\(/],
    ["any type", /:\s*any\b|\bas any\b|<any>/],
    ["div onClick", /<div[^>]*\sonClick=/],
    ["hover:scale", /hover:scale-/],
    ["transition-all", /transition-all/],
    ["dangerouslySetInnerHTML", /dangerouslySetInnerHTML/],
    ["gradient headline text", /bg-clip-text/],
    ["purple / indigo / violet", /\b(purple|indigo|violet)-\d/],
  ];
  const HYPE_WORDS = /supercharge|seamless|cutting[- ]edge|revolutionary|effortless|game[- ]chang|unleash/i;

  it("scans every source file", () => {
    expect(Object.keys(sources).length).toBeGreaterThan(20);
  });

  it("has no banned code patterns", () => {
    const problems = Object.entries(sources).flatMap(([file, code]) =>
      BANNED_CODE.filter(([, pattern]) => pattern.test(code)).map(([name]) => `${file}: ${name}`),
    );
    expect(problems).toEqual([]);
  });

  it("has no hype words in EN or BM copy", () => {
    const copy = JSON.stringify(en) + JSON.stringify(ms);
    expect(copy).not.toMatch(HYPE_WORDS);
  });
});

describe("Settings shows plain words only (VEN-42)", () => {
  it("hides raw server details like model file names and 'production'", async () => {
    const payloads: Record<string, unknown> = {
      "/api/v1/health": { status: "ok", service: "VendraLoop API", version: "0.1.0", environment: "production", timestamp_utc: "2026-12-04T00:00:00Z" },
      "/api/v1/ready": {
        status: "ready",
        service: "VendraLoop API",
        version: "0.1.0",
        checks: {
          database: { status: "ready", detail: "Supabase REST endpoint is reachable." },
          decision_engine_artefacts: { status: "ready", detail: "Loaded quantile LightGBM artefacts (v1.0-lgbm-quantile-kaggle)." },
        },
      },
    };
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const path = new URL(String(input), "http://localhost").pathname;
      return new Response(JSON.stringify(payloads[path] ?? {}), { status: 200, headers: { "Content-Type": "application/json" } });
    });
    renderWithLanguage(<SystemHealthPanel />);

    expect(await screen.findByText("Stock estimates")).toBeInTheDocument();
    expect(screen.getByText("App connection")).toBeInTheDocument();
    expect(screen.getByText("0.1.0")).toBeInTheDocument();
    const text = document.body.textContent ?? "";
    for (const raw of ["LightGBM", "lgbm", "Supabase", "production", "API"]) {
      expect(text, raw).not.toContain(raw);
    }
  });
});
