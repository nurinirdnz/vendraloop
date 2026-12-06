import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { FeatureGuide } from "../features/guide/FeatureGuide";
import { LanguageProvider, type LanguageCode } from "../i18n/LanguageContext";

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
    expect(screen.getByText("Tekan Kongsi ke WhatsApp untuk menghantar senarai.")).toBeInTheDocument();
  });
});
