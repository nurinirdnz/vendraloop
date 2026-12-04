import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { ShoppingListView } from "../features/shopping/ShoppingListView";
import { LanguageProvider } from "../i18n/LanguageContext";
import type { ShoppingItem, ShoppingList } from "../lib/shopping";

vi.mock("../lib/ownerSettings", () => ({
  loadRestockBudget: vi.fn().mockResolvedValue(null),
  saveRestockBudget: vi.fn().mockResolvedValue(undefined),
}));

function item(overrides: Partial<ShoppingItem>): ShoppingItem {
  return {
    key: "LATTE",
    productName: "Nescafe Latte",
    category: "coffee_tea",
    units: 2,
    packSize: 24,
    cartons: 1,
    costRm: 48,
    profitRm: 3,
    daysToEmpty: 1.6,
    machineNames: ["UiTM Library"],
    ...overrides,
  };
}

function listOf(items: ShoppingItem[]): ShoppingList {
  return {
    items,
    slowSellers: [],
    totalUnits: 0,
    totalCartons: 0,
    totalCostRm: 0,
    totalProfitRm: 0,
  };
}

function renderView(items: ShoppingItem[], language: "en" | "ms" = "en") {
  return render(
    <LanguageProvider initialLanguage={language}>
      <ShoppingListView list={listOf(items)} riskRm={new Map()} ownerId="owner-1" />
    </LanguageProvider>,
  );
}

describe("Why each item is on the Restock list", () => {
  it("says when the item may run out, rounded to whole days", () => {
    renderView([item({ daysToEmpty: 1.6 })]);
    expect(screen.getByText("May run out in about 2 day(s)")).toBeInTheDocument();
  });

  it("says 'today' under one day and 'Empty now' at zero", () => {
    renderView([
      item({ key: "A", productName: "Latte", daysToEmpty: 0.4 }),
      item({ key: "B", productName: "Water", daysToEmpty: 0 }),
    ]);
    expect(screen.getByText("May run out today")).toBeInTheDocument();
    expect(screen.getByText("Empty now")).toBeInTheDocument();
  });

  it("shows the spare pieces left from a whole carton", () => {
    renderView([item({ units: 2, cartons: 1, packSize: 24 })]);
    expect(
      screen.getByText(
        "22 spare pcs for later refills. If you still have some at home, you may not need to buy.",
      ),
    ).toBeInTheDocument();
  });

  it("hides the spare line when the cartons are used up exactly", () => {
    renderView([item({ units: 24, cartons: 1, packSize: 24 })]);
    expect(screen.queryByText(/spare pcs/)).not.toBeInTheDocument();
  });

  it("shows both lines in Bahasa Melayu", () => {
    renderView([item({ daysToEmpty: 3 })], "ms");
    expect(screen.getByText("Mungkin habis dalam kira-kira 3 hari")).toBeInTheDocument();
    expect(screen.getByText(/^22 biji lebih untuk isi lain kali/)).toBeInTheDocument();
  });
});
