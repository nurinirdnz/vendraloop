import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ShoppingListView } from "../features/shopping/ShoppingListView";
import { BUDGET_SAVE_DELAY_MS, BUDGET_STORAGE_PREFIX } from "../features/shopping/useSavedBudget";
import { LanguageProvider } from "../i18n/LanguageContext";
import type { ShoppingItem, ShoppingList } from "../lib/shopping";

const account = vi.hoisted(() => ({
  loadRestockBudget: vi.fn<(ownerId: string) => Promise<number | null>>(),
  saveRestockBudget: vi.fn<(ownerId: string, budgetRm: number | null) => Promise<void>>(),
}));

vi.mock("../lib/ownerSettings", () => account);

const OWNER = "owner-1";
const PHONE_KEY = `${BUDGET_STORAGE_PREFIX}${OWNER}`;
const BOX = "Your budget (RM)";

/** Waits past the save delay so a pending account save runs. */
async function passSaveDelay(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, BUDGET_SAVE_DELAY_MS + 50));
  });
}

function item(key: string, productName: string, costRm: number): ShoppingItem {
  return {
    key,
    productName,
    category: "chilled_beverage",
    units: 10,
    packSize: 24,
    cartons: 1,
    costRm,
    profitRm: 5,
    daysToEmpty: 1,
    machineNames: ["UiTM Library"],
  };
}

const LIST: ShoppingList = {
  items: [item("COFFEE", "Iced coffee", 60), item("WATER", "Mineral water", 20)],
  slowSellers: [],
  totalUnits: 20,
  totalCartons: 2,
  totalCostRm: 80,
  totalProfitRm: 10,
};

// Water protects more profit per ringgit (RM 10 for RM 20) than coffee (RM 12 for RM 60).
const RISK = new Map([
  ["COFFEE", 12],
  ["WATER", 10],
]);

function renderView(language: "en" | "ms" = "en") {
  return render(
    <LanguageProvider initialLanguage={language}>
      <ShoppingListView list={LIST} riskRm={RISK} ownerId={OWNER} />
    </LanguageProvider>,
  );
}

function whatsAppText(): string {
  const href = screen.getByRole("link", { name: "Share to WhatsApp" }).getAttribute("href") ?? "";
  return decodeURIComponent(href.split("?text=")[1] ?? "");
}

describe("Restock budget saved to the account (#3)", () => {
  beforeEach(() => {
    account.loadRestockBudget.mockReset().mockResolvedValue(null);
    account.saveRestockBudget.mockReset().mockResolvedValue(undefined);
  });

  afterEach(() => {
    window.localStorage.clear();
  });

  it("opens with the budget from the account, even if this phone has an older one", async () => {
    window.localStorage.setItem(PHONE_KEY, "50");
    account.loadRestockBudget.mockResolvedValue(100);
    renderView();

    await waitFor(() => expect(screen.getByLabelText(BOX)).toHaveValue(100));
    expect(account.loadRestockBudget).toHaveBeenCalledWith(OWNER);
    expect(window.localStorage.getItem(PHONE_KEY)).toBe("100");
    // Loading the account copy must not save it straight back.
    await passSaveDelay();
    expect(account.saveRestockBudget).not.toHaveBeenCalled();
  });

  it("saves once to the account after the owner stops typing, and shows it is saved", async () => {
    renderView();
    const box = screen.getByLabelText(BOX);
    fireEvent.change(box, { target: { value: "7" } });
    fireEvent.change(box, { target: { value: "75" } });
    await passSaveDelay();

    expect(account.saveRestockBudget).toHaveBeenCalledTimes(1);
    expect(account.saveRestockBudget).toHaveBeenCalledWith(OWNER, 75);
    expect(await screen.findByText("Budget saved")).toBeInTheDocument();
  });

  it("clears the budget in the account when the box is emptied", async () => {
    account.loadRestockBudget.mockResolvedValue(100);
    renderView();
    await waitFor(() => expect(screen.getByLabelText(BOX)).toHaveValue(100));

    fireEvent.change(screen.getByLabelText(BOX), { target: { value: "" } });
    await passSaveDelay();
    expect(account.saveRestockBudget).toHaveBeenCalledWith(OWNER, null);
    expect(window.localStorage.getItem(PHONE_KEY)).toBeNull();
  });

  it("does not save a negative amount", async () => {
    renderView();
    fireEvent.change(screen.getByLabelText(BOX), { target: { value: "-10" } });
    await passSaveDelay();
    expect(account.saveRestockBudget).not.toHaveBeenCalled();
  });

  it("keeps the budget on this phone and says so when the account save fails", async () => {
    account.saveRestockBudget.mockRejectedValue(new Error("offline"));
    renderView();
    fireEvent.change(screen.getByLabelText(BOX), { target: { value: "60" } });
    await passSaveDelay();

    expect(
      await screen.findByText("Saved on this phone only. We will try again when you change it."),
    ).toBeInTheDocument();
    expect(window.localStorage.getItem(PHONE_KEY)).toBe("60");
    expect(screen.getByRole("region", { name: "Buy first" })).toBeInTheDocument();
  });

  it("keeps what the owner typed if the account copy arrives late", async () => {
    let finishLoad: (budget: number | null) => void = () => {};
    account.loadRestockBudget.mockReturnValue(
      new Promise((resolve) => {
        finishLoad = resolve;
      }),
    );
    renderView();
    fireEvent.change(screen.getByLabelText(BOX), { target: { value: "30" } });
    await act(async () => {
      finishLoad(100);
    });
    expect(screen.getByLabelText(BOX)).toHaveValue(30);
  });

  it("works with the phone copy when the account cannot be reached", async () => {
    window.localStorage.setItem(PHONE_KEY, "40");
    account.loadRestockBudget.mockRejectedValue(new Error("offline"));
    renderView();
    await act(async () => {});
    expect(screen.getByLabelText(BOX)).toHaveValue(40);
  });
});

describe("Restock budget box (#3)", () => {
  beforeEach(() => {
    account.loadRestockBudget.mockReset().mockResolvedValue(null);
    account.saveRestockBudget.mockReset().mockResolvedValue(undefined);
  });

  afterEach(() => {
    window.localStorage.clear();
  });

  it("shows the full list as before when the budget box is empty", () => {
    renderView();
    expect(screen.getByLabelText("Your budget (RM)")).toHaveValue(null);
    expect(screen.queryByRole("heading", { name: "Buy first" })).not.toBeInTheDocument();
    expect(screen.getByText("RM 80.00")).toBeInTheDocument();
    expect(whatsAppText()).toContain("Iced coffee");
  });

  it("splits the list into Buy first and Can wait, and shares only Buy first", () => {
    renderView();
    fireEvent.change(screen.getByLabelText("Your budget (RM)"), { target: { value: "50" } });

    const buyFirst = screen.getByRole("region", { name: "Buy first" });
    expect(buyFirst).toHaveTextContent("Mineral water");
    expect(buyFirst).not.toHaveTextContent("Iced coffee");
    expect(within(buyFirst).getByText("RM 20.00 of RM 50.00 used · RM 30.00 left")).toBeInTheDocument();

    const canWait = screen.getByRole("region", { name: "Can wait" });
    expect(canWait).toHaveTextContent("Iced coffee");
    expect(canWait).not.toHaveTextContent("Mineral water");
    expect(
      within(canWait).getByText(
        "If you skip these, you may lose about RM 12.00 profit before your next visit (estimate).",
      ),
    ).toBeInTheDocument();

    const message = whatsAppText();
    expect(message).toContain("Mineral water");
    expect(message).not.toContain("Iced coffee");
  });

  it("says the budget is too small instead of 'nothing to buy' when no carton fits", () => {
    renderView();
    fireEvent.change(screen.getByLabelText("Your budget (RM)"), { target: { value: "5" } });

    const buyFirst = screen.getByRole("region", { name: "Buy first" });
    expect(
      within(buyFirst).getByText("Your budget is not enough for one full carton on this list."),
    ).toBeInTheDocument();
    expect(whatsAppText()).toContain("Your budget is not enough");
  });

  it("asks for a valid amount when the budget is negative, and keeps the full list", () => {
    renderView();
    const box = screen.getByLabelText("Your budget (RM)");
    fireEvent.change(box, { target: { value: "-10" } });

    expect(screen.getByText("Please enter an amount of RM 0 or more.")).toBeInTheDocument();
    expect(box).toHaveAttribute("aria-invalid", "true");
    expect(screen.queryByRole("heading", { name: "Buy first" })).not.toBeInTheDocument();
  });

  it("shows the budget words in Bahasa Melayu", () => {
    renderView("ms");
    fireEvent.change(screen.getByLabelText("Bajet anda (RM)"), { target: { value: "50" } });
    expect(screen.getByRole("region", { name: "Beli dahulu" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Boleh tunggu" })).toBeInTheDocument();
  });
});
