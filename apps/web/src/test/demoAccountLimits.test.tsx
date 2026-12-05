import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LanguageProvider } from "../i18n/LanguageContext";
import type { MachineWithSlots } from "../lib/supabase";
import { MachinesPage } from "../pages/MachinesPage";
import { ResetPasswordPage } from "../pages/ResetPasswordPage";

const DEMO_EMAIL = "demo@vendraloop.test";

const mocks = vi.hoisted(() => ({
  session: null as unknown,
  listOwnerMachines: vi.fn(),
  updateUser: vi.fn(),
}));

vi.mock("../lib/supabase", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/supabase")>();
  return {
    ...actual,
    getSupabaseClient: () => ({
      auth: {
        getSession: () => Promise.resolve({ data: { session: mocks.session } }),
        onAuthStateChange: (callback: (event: string, value: unknown) => void) => {
          callback("INITIAL_SESSION", mocks.session);
          return { data: { subscription: { unsubscribe: () => undefined } } };
        },
        updateUser: mocks.updateUser,
      },
      // Repair contact and problem list reads: nothing saved.
      from: () => ({
        select: () => ({
          eq: () => ({ maybeSingle: () => Promise.resolve({ data: null, error: null }) }),
        }),
      }),
    }),
    listOwnerMachines: mocks.listOwnerMachines,
    listOpenHealthIssues: () => Promise.resolve([]),
  };
});

const MACHINE: MachineWithSlots = {
  id: "machine-1",
  machine_code: "VM-01",
  name: "UiTM Library",
  location_name: "Blok A",
  district: "Shah Alam",
  status: "active",
  created_at: "2026-12-01T00:00:00.000Z",
  stock_checked_at: new Date().toISOString(),
  lat: null,
  lng: null,
  slots: [
    {
      id: "s1",
      machine_id: "machine-1",
      selection_code: "A1",
      sku_code: "SKU-A1",
      product_name: "Iced Coffee",
      category: "coffee_tea",
      capacity: 10,
      current_stock: 5,
      wholesale_cost_rm: 2,
      retail_price_rm: 4.5,
      empty_earlier_flag: false,
    },
  ],
};

function signInAs(email: string): void {
  mocks.session = { access_token: "token", user: { id: "user-1", email } };
}

function renderUi(ui: React.ReactElement) {
  return render(
    <LanguageProvider>
      <MemoryRouter>{ui}</MemoryRouter>
    </LanguageProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("VITE_DEMO_EMAIL", DEMO_EMAIL);
  vi.stubEnv("VITE_DEMO_PASSWORD", "demo-pass-123");
  mocks.listOwnerMachines.mockResolvedValue([MACHINE]);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("The shared demo account cannot remove machines or items", () => {
  it("hides Remove this machine and Remove this item, and says why", async () => {
    signInAs(DEMO_EMAIL);
    const user = userEvent.setup();
    renderUi(<MachinesPage />);

    await user.click(await screen.findByRole("button", { name: "Change Iced Coffee" }));
    expect(screen.queryByRole("button", { name: "Remove this machine" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Remove this item" })).not.toBeInTheDocument();
    expect(screen.getAllByText(/Removing is turned off in the demo account/)).toHaveLength(2);
  });

  it("still shows both remove buttons to a real owner", async () => {
    signInAs("ali@gmail.com");
    const user = userEvent.setup();
    renderUi(<MachinesPage />);

    await user.click(await screen.findByRole("button", { name: "Change Iced Coffee" }));
    expect(screen.getByRole("button", { name: "Remove this machine" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Remove this item" })).toBeInTheDocument();
    expect(screen.queryByText(/Removing is turned off/)).not.toBeInTheDocument();
  });
});

describe("The shared demo account cannot set a new password", () => {
  it("shows no password form, only a note and Create account", async () => {
    signInAs(DEMO_EMAIL);
    renderUi(<ResetPasswordPage />);

    expect(await screen.findByText(/The demo account password cannot be changed/)).toBeInTheDocument();
    expect(screen.queryByLabelText("New password")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Create account" })).toHaveAttribute("href", "/login?mode=signup");
    expect(mocks.updateUser).not.toHaveBeenCalled();
  });
});
