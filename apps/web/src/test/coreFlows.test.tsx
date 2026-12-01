import type { ReactElement } from "react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AuthForm } from "../features/auth/AuthForm";
import { AddMachineWizard } from "../features/machines/AddMachineWizard";
import { LanguageProvider } from "../i18n/LanguageContext";
import { MachinesPage } from "../pages/MachinesPage";

const mocks = vi.hoisted(() => ({
  auth: {
    getSession: vi.fn(),
    onAuthStateChange: vi.fn(),
    signInWithPassword: vi.fn(),
    signUp: vi.fn(),
    signOut: vi.fn(),
  },
  createMachineWithSlots: vi.fn(),
  listOwnerMachines: vi.fn(),
}));

vi.mock("../lib/supabase", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/supabase")>();
  return {
    ...actual,
    getSupabaseClient: () => ({ auth: mocks.auth }),
    createMachineWithSlots: mocks.createMachineWithSlots,
    listOwnerMachines: mocks.listOwnerMachines,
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

    expect(await screen.findByText(/we sent a confirmation link to new@example.com/i)).toBeInTheDocument();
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
