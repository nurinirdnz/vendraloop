import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { AddMachineWizard } from "../features/machines/AddMachineWizard";
import { LanguageProvider } from "../i18n/LanguageContext";

vi.mock("../lib/supabase", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/supabase")>();
  return { ...actual, createMachineWithSlots: vi.fn() };
});

function openSlotsStep(language: "en" | "ms" = "en") {
  render(
    <LanguageProvider initialLanguage={language}>
      <AddMachineWizard ownerId="owner-1" existingMachineCount={0} onSaved={() => undefined} />
    </LanguageProvider>,
  );
  const name = language === "en" ? "Machine name" : "Nama mesin";
  fireEvent.change(screen.getByLabelText(name), { target: { value: "VM Testing" } });
  fireEvent.change(screen.getByLabelText(language === "en" ? "Location" : "Lokasi"), {
    target: { value: "Blok A, UiTM Shah Alam" },
  });
  fireEvent.click(screen.getByRole("button", { name: language === "en" ? "Next" : "Seterusnya" }));
}

function slotCodes(label = "Slot code"): string[] {
  return screen.getAllByLabelText(label).map((input) => (input as HTMLInputElement).value);
}

describe("Add machine wizard slots", () => {
  it("says the rest can be added later, and allows up to 12 starter slots", () => {
    openSlotsStep();
    expect(
      screen.getByText(
        "Enter your machine, then the items you sell most. You can add the rest later with Add item.",
      ),
    ).toBeInTheDocument();
    expect(slotCodes()).toEqual(["A1", "A2", "A3"]);

    const addSlot = screen.getByRole("button", { name: "Add slot" });
    for (let i = 0; i < 9; i += 1) {
      fireEvent.click(addSlot);
    }
    expect(slotCodes()).toHaveLength(12);
    expect(slotCodes()[11]).toBe("A12");
    expect(addSlot).toBeDisabled();
    expect(screen.getByText("Start with 3 to 12 slots. Add more later with Add item.")).toBeInTheDocument();
  });

  it("gives each new slot the next free code, even after one is removed or renamed", () => {
    openSlotsStep();
    const addSlot = screen.getByRole("button", { name: "Add slot" });
    fireEvent.click(addSlot);
    fireEvent.click(screen.getByRole("button", { name: "Remove slot 2" }));
    expect(slotCodes()).toEqual(["A1", "A3", "A4"]);

    fireEvent.click(addSlot);
    expect(slotCodes()).toEqual(["A1", "A3", "A4", "A5"]);

    // Machines numbered 101, 102 … keep that style.
    const inputs = screen.getAllByLabelText("Slot code");
    ["101", "102", "103", "104"].forEach((code, index) => {
      fireEvent.change(inputs[index], { target: { value: code } });
    });
    fireEvent.click(addSlot);
    expect(slotCodes()[4]).toBe("105");
  });
});

describe("Add machine wizard validation focus", () => {
  it("focuses the first invalid field on step 1 and respects reduced motion", async () => {
    const scrollMock = vi.fn();
    Element.prototype.scrollIntoView = scrollMock;
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: query === "(prefers-reduced-motion: reduce)",
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    });

    render(
      <LanguageProvider initialLanguage="en">
        <AddMachineWizard ownerId="owner-1" existingMachineCount={0} onSaved={() => undefined} />
      </LanguageProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Next" }));

    const nameInput = screen.getByLabelText("Machine name");
    await waitFor(() => {
      expect(nameInput).toHaveAttribute("aria-invalid", "true");
      expect(document.activeElement).toBe(nameInput);
    });
    expect(scrollMock).toHaveBeenCalledWith({ behavior: "auto", block: "center" });
  });

  it("focuses the first invalid field on step 2 when a later slot has an error", async () => {
    Element.prototype.scrollIntoView = vi.fn();
    openSlotsStep();

    // Fill slot 1 completely so slot 2 is the first slot with a missing product name.
    const productInputs = screen.getAllByLabelText("Product name");
    const stockInputs = screen.getAllByLabelText("Stock now (units)");
    const buyInputs = screen.getAllByLabelText("Buy price (RM)");
    const sellInputs = screen.getAllByLabelText("Sell price (RM)");

    fireEvent.change(productInputs[0], { target: { value: "100PLUS 325ml" } });
    fireEvent.change(stockInputs[0], { target: { value: "10" } });
    fireEvent.change(buyInputs[0], { target: { value: "1.30" } });
    fireEvent.change(sellInputs[0], { target: { value: "2.50" } });

    fireEvent.click(screen.getByRole("button", { name: "Save machine" }));

    await waitFor(() => {
      expect(productInputs[1]).toHaveAttribute("aria-invalid", "true");
      expect(document.activeElement).toBe(productInputs[1]);
    });
  });
});