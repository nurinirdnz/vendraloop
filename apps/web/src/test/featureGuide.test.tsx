import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { FeatureGuide } from "../features/guide/FeatureGuide";
import { en } from "../i18n/en";
import { LanguageProvider, type LanguageCode } from "../i18n/LanguageContext";
import { ms } from "../i18n/ms";

function renderGuide(language: LanguageCode) {
  return render(
    <MemoryRouter>
      <LanguageProvider initialLanguage={language}>
        <FeatureGuide />
      </LanguageProvider>
    </MemoryRouter>,
  );
}

describe("Guest Home guide", () => {
  it("lists the six tools, each with three steps, and links to the demo and How VendraLoop works", () => {
    renderGuide("en");
    const guide = screen.getByRole("region", { name: "What VendraLoop does for you" });
    const tools = within(guide).getAllByRole("heading", { level: 3 }).map((heading) => heading.textContent);
    expect(tools).toEqual([
      "Stock count", "Next visit", "Restock list", "Problems and customer reports", "Fleet map and trips", "Insights",
    ]);
    for (const steps of within(guide).getAllByRole("list").slice(1)) {
      expect(within(steps).getAllByRole("listitem")).toHaveLength(3);
    }
    expect(screen.getByRole("link", { name: "Try it in the demo" })).toHaveAttribute("href", "/login");
    expect(screen.getByRole("link", { name: "How our estimates work" })).toHaveAttribute("href", "/how-it-works");
  });

  it("speaks Bahasa Melayu with the same menu names as the app", () => {
    renderGuide("ms");
    expect(screen.getByRole("heading", { name: "Apa yang VendraLoop boleh bantu" })).toBeInTheDocument();
    expect(screen.getByText("Buka Beli stok.")).toBeInTheDocument();
    expect(screen.getByText("Kongsi senarai ke WhatsApp apabila sudah sedia.")).toBeInTheDocument();
  });

  it.each([
    { language: "en", dictionary: en, nextCount: "7 of 10 items", filled: "10 of 10 items", sales: "Wed: 8 items sold" },
    { language: "ms", dictionary: ms, nextCount: "7 daripada 10 barang", filled: "10 daripada 10 barang", sales: "Rab: 8 barang terjual" },
  ] as const)("labels and runs all six local examples in $language", async ({ language, dictionary, nextCount, filled, sales }) => {
    const user = userEvent.setup();
    const fetch = vi.spyOn(globalThis, "fetch");
    const { guide, guidePreview: copy } = dictionary;
    renderGuide(language);

    try {
      const tools = [guide.stockTitle, guide.visitTitle, guide.restockTitle, guide.problemsTitle, guide.fleetTitle, guide.insightsTitle];
      const [stock, visit, restock, problems, fleet, insights] = tools.map((feature) => {
        const name = copy.sampleOf.replace("{feature}", feature);
        const example = screen.getByRole("group", { name });
        expect(example).toHaveAttribute("data-sample", "true");
        expect(within(example).getByText(copy.sample)).toBeVisible();
        return within(example);
      });

      const add = stock.getByRole("button", { name: copy.addStock });
      add.focus();
      await user.keyboard("{Enter}");
      expect(stock.getByRole("status")).toHaveTextContent(nextCount);
      for (let i = 0; i < 3; i++) await user.click(add);
      expect(stock.getByRole("status")).toHaveTextContent(filled);
      expect(add).toBeDisabled();
      await user.click(stock.getByRole("button", { name: copy.removeStock }));
      expect(add).toBeEnabled();

      const library = visit.getByRole("button", { name: copy.library });
      await user.click(library);
      expect(library).toHaveAttribute("aria-pressed", "true");
      expect(visit.getByRole("status")).toHaveTextContent(copy.inThreeDays);

      const water = restock.getByRole("checkbox", { name: copy.packWater });
      water.focus();
      await user.keyboard(" ");
      expect(water).toBeChecked();
      expect(restock.getByRole("checkbox", { name: copy.packSnacks })).not.toBeChecked();

      const report = problems.getByRole("button", { name: copy.previewReport });
      expect(report).toHaveAttribute("aria-expanded", "false");
      await user.click(report);
      expect(report).toHaveAttribute("aria-expanded", "true");
      const reportText = problems.getByText(copy.newReport).parentElement;
      expect(reportText).toBeVisible();
      expect(reportText).toHaveTextContent(copy.reportIssue);

      const stop = fleet.getByRole("button", { name: copy.showStop.replace("{count}", "2") });
      await user.click(stop);
      expect(stop).toHaveAttribute("aria-pressed", "true");
      expect(fleet.getByRole("status")).toHaveTextContent(copy.cooling);

      const wednesday = insights.getByRole("button", { name: sales });
      await user.click(wednesday);
      expect(wednesday).toHaveAttribute("aria-pressed", "true");
      expect(insights.getByRole("status")).toHaveTextContent(sales);
      expect(fetch).not.toHaveBeenCalled();
    } finally {
      fetch.mockRestore();
    }
  });
});
