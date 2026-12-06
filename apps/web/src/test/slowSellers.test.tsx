import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { LanguageProvider, type LanguageCode } from "../i18n/LanguageContext";
import { SlowSellers, groupSlowSellers } from "../features/shopping/SlowSellers";
import type { SlowSellerTip } from "../lib/shopping";

function tip(productName: string, machineName: string, unitsPerDay: number): SlowSellerTip {
  return { key: `${machineName}-${productName}`, productName, machineName, unitsPerDay };
}

const TIPS = [
  tip("Mineral Water", "Central i-City", 0.4),
  tip("Oat Bar", "Central i-City", 0.2),
  tip("Mineral Water", "SACC Mall", 0.1),
  tip("Isotonic Drink", "Hospital Lobby", 0.6),
  tip("Mineral Water", "Hospital Lobby", 0.02),
];

function renderSlow(language: LanguageCode = "en") {
  return render(
    <LanguageProvider initialLanguage={language}>
      <SlowSellers tips={TIPS} />
    </LanguageProvider>,
  );
}

describe("slow seller grouping", () => {
  it("groups by product, most machines first, slowest machine first inside", () => {
    const groups = groupSlowSellers(TIPS, "product", "");
    expect(groups.map((group) => [group.name, group.tips.length])).toEqual([
      ["Mineral Water", 3], ["Isotonic Drink", 1], ["Oat Bar", 1],
    ]);
    expect(groups[0].tips.map((row) => row.machineName)).toEqual(["Hospital Lobby", "SACC Mall", "Central i-City"]);
  });

  it("groups by machine", () => {
    expect(groupSlowSellers(TIPS, "machine", "").map((group) => [group.name, group.tips.length])).toEqual([
      ["Central i-City", 2], ["Hospital Lobby", 2], ["SACC Mall", 1],
    ]);
  });

  it("searches product and machine names, ignoring case and spaces around", () => {
    expect(groupSlowSellers(TIPS, "product", "  sacc ").map((group) => group.name)).toEqual(["Mineral Water"]);
    expect(groupSlowSellers(TIPS, "machine", "OAT").map((group) => group.name)).toEqual(["Central i-City"]);
    expect(groupSlowSellers(TIPS, "product", "coffee")).toEqual([]);
  });
});

describe("Slow sellers on the Restock page", () => {
  it("says the advice once and shows closed product rows with how many machines", () => {
    renderSlow();
    expect(screen.getByText(/5 items in 3 machines sell less than 1 a day/)).toBeInTheDocument();
    expect(screen.getAllByText(/Think about swapping/)).toHaveLength(1);

    const water = screen.getByText("Mineral Water").closest("details");
    expect(water).not.toBeNull();
    expect(water?.open).toBe(false);
    expect(within(water as HTMLElement).getByText("Slow at 3 machines")).toBeInTheDocument();
    // Rough daily sales, never shown as a confident "0".
    expect(within(water as HTMLElement).getByText("Usually about 0.4 a day")).toBeInTheDocument();
    expect(within(water as HTMLElement).getByText("Almost none sold")).toBeInTheDocument();
  });

  it("switches to one row per machine", async () => {
    const user = userEvent.setup();
    renderSlow();
    await user.click(screen.getByRole("button", { name: "By machine" }));
    expect(screen.getByRole("button", { name: "By machine" })).toHaveAttribute("aria-pressed", "true");
    const central = screen.getByText("Central i-City").closest("details") as HTMLElement;
    expect(within(central).getByText("2 slow items")).toBeInTheDocument();
    expect(within(central).getByText("Oat Bar")).toBeInTheDocument();
  });

  it("narrows the list as the owner types, opens the matches, and says when nothing matches", async () => {
    const user = userEvent.setup();
    renderSlow();
    const search = screen.getByLabelText("Search product or machine");

    await user.type(search, "hospital");
    expect(screen.getByRole("status")).toHaveTextContent("Showing 2 of 5");
    expect(screen.queryByText("Oat Bar")).not.toBeInTheDocument();
    expect(screen.getByText("Isotonic Drink").closest("details")?.open).toBe(true);

    await user.clear(search);
    await user.type(search, "coffee");
    expect(screen.getByRole("status")).toHaveTextContent('Nothing matches "coffee".');

    await user.click(screen.getByRole("button", { name: "Clear search" }));
    expect(search).toHaveValue("");
    expect(screen.getByText("Oat Bar")).toBeInTheDocument();
  });

  it("uses Bahasa Melayu", () => {
    renderSlow("ms");
    expect(screen.getByText(/5 barang di 3 mesin laku kurang dari 1 sehari/)).toBeInTheDocument();
    expect(screen.getByLabelText("Cari barang atau mesin")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Ikut mesin" })).toBeInTheDocument();
    expect(screen.getByText("Kurang laku di 3 mesin")).toBeInTheDocument();
  });
});
