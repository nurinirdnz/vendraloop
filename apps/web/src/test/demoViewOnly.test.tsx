import { act, render, renderHook, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoAccountNotice } from "../features/auth/DemoAccountNotice";
import { SlotGrid } from "../features/machines/SlotGrid";
import { BUDGET_SAVE_DELAY_MS, BUDGET_STORAGE_PREFIX, useSavedBudget } from "../features/shopping/useSavedBudget";
import { LanguageProvider, type LanguageCode } from "../i18n/LanguageContext";
import type { SlotRow } from "../lib/supabase";

const DEMO_EMAIL = "demo@vendraloop.test";

const mocks = vi.hoisted(() => ({
  user: { id: "owner-1", email: "owner@test.my" } as { id: string; email: string },
  saveStockUpdate: vi.fn(),
  loadRestockBudget: vi.fn(),
  saveRestockBudget: vi.fn(),
  rpc: vi.fn(),
}));

vi.mock("../features/auth/useAuth", () => ({
  useAuth: () => ({ isConfigured: true, isLoading: false, user: mocks.user }),
}));
vi.mock("../lib/supabase", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/supabase")>()),
  saveStockUpdate: mocks.saveStockUpdate,
  getSupabaseClient: () => ({ rpc: mocks.rpc }),
}));
vi.mock("../lib/ownerSettings", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/ownerSettings")>()),
  loadRestockBudget: mocks.loadRestockBudget,
  saveRestockBudget: mocks.saveRestockBudget,
}));

const SLOT: SlotRow = {
  id: "slot-1", machine_id: "machine-1", selection_code: "A1", sku_code: "SKU-ICED-COFFEE",
  product_name: "Iced Coffee", category: "coffee_tea", capacity: 10, current_stock: 5,
  wholesale_cost_rm: 2.1, retail_price_rm: 4.5, empty_earlier_flag: false,
};

function useDemo(): void {
  mocks.user = { id: "demo-1", email: DEMO_EMAIL };
}

function renderGrid(language: LanguageCode = "en") {
  return render(
    <LanguageProvider initialLanguage={language}>
      <SlotGrid ownerId={mocks.user.id} machineId="machine-1" slots={[SLOT]} />
    </LanguageProvider>,
  );
}

describe("Shared demo account is view only", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    vi.stubEnv("VITE_DEMO_EMAIL", DEMO_EMAIL);
    vi.stubEnv("VITE_DEMO_PASSWORD", "demo-pass-123");
    mocks.user = { id: "owner-1", email: "owner@test.my" };
    mocks.loadRestockBudget.mockResolvedValue(null);
    mocks.saveRestockBudget.mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  it("lets a demo visitor try stock counts on screen but offers no Save", async () => {
    useDemo();
    const user = userEvent.setup();
    renderGrid();

    await user.click(screen.getByRole("button", { name: "Add one Iced Coffee" }));
    expect(screen.getByText("Changed")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Save stock update" })).not.toBeInTheDocument();
    expect(screen.getByText("Saving is off in the demo account, so every visitor sees the same sample.")).toBeInTheDocument();
    expect(mocks.saveStockUpdate).not.toHaveBeenCalled();
  });

  it("explains it in Bahasa Melayu", () => {
    useDemo();
    renderGrid("ms");
    expect(screen.getByText("Simpanan ditutup dalam akaun demo, supaya setiap pelawat melihat contoh yang sama.")).toBeInTheDocument();
  });

  it("keeps Save for a normal owner, with no demo note", () => {
    renderGrid();
    expect(screen.getByRole("button", { name: "Save stock update" })).toBeInTheDocument();
    expect(screen.queryByText(/Saving is off in the demo account/)).not.toBeInTheDocument();
  });

  it("uses a typed budget on screen without saving it to the account or the phone", async () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => useSavedBudget("demo-1", false));
    act(() => result.current.setBudgetText("120"));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(BUDGET_SAVE_DELAY_MS + 100);
    });

    expect(result.current.budgetText).toBe("120");
    expect(mocks.saveRestockBudget).not.toHaveBeenCalled();
    expect(window.localStorage.getItem(`${BUDGET_STORAGE_PREFIX}demo-1`)).toBeNull();
  });

  describe("Bring dates up to today", () => {
    const realLocation = window.location;
    const reload = vi.fn();

    beforeEach(() => {
      Object.defineProperty(window, "location", { configurable: true, value: { ...realLocation, reload } });
    });

    afterEach(() => {
      Object.defineProperty(window, "location", { configurable: true, value: realLocation });
    });

    it("moves the demo dates forward, then reloads so every screen shows them", async () => {
      useDemo();
      mocks.rpc.mockResolvedValue({ data: null, error: null });
      const user = userEvent.setup();
      render(<LanguageProvider><DemoAccountNotice /></LanguageProvider>);

      await user.click(screen.getByRole("button", { name: "Bring dates up to today" }));
      expect(mocks.rpc).toHaveBeenCalledWith("refresh_demo_data");
      expect(reload).toHaveBeenCalled();
    });

    it("says so in Bahasa Melayu when the dates could not be updated, and stays on the page", async () => {
      useDemo();
      mocks.rpc.mockResolvedValue({ data: null, error: { message: "Only the demo account can be refreshed" } });
      const user = userEvent.setup();
      render(<LanguageProvider initialLanguage="ms"><DemoAccountNotice /></LanguageProvider>);

      await user.click(screen.getByRole("button", { name: "Kemas kini tarikh ke hari ini" }));
      expect(await screen.findByText("Tarikh demo tidak dapat dikemas kini. Sila cuba lagi.")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Kemas kini tarikh ke hari ini" })).toBeEnabled();
      expect(reload).not.toHaveBeenCalled();
    });

    it("is not shown to a normal owner", () => {
      render(<LanguageProvider><DemoAccountNotice /></LanguageProvider>);
      expect(screen.queryByRole("button", { name: "Bring dates up to today" })).not.toBeInTheDocument();
    });
  });
});
