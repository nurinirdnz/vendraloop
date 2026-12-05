import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AddMachineWizard } from "../features/machines/AddMachineWizard";
import { LanguageProvider } from "../i18n/LanguageContext";
import type { LatLng } from "../lib/geocode";

const mocks = vi.hoisted(() => ({ createMachineWithSlots: vi.fn() }));

vi.mock("../lib/supabase", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/supabase")>()),
  createMachineWithSlots: mocks.createMachineWithSlots,
}));
vi.mock("../features/machines/PinMap", () => ({
  PinMap: ({ onPick, label }: { onPick: (point: LatLng) => void; label: string }) => (
    <div role="region" aria-label={label}>
      <button type="button" onClick={() => onPick({ lat: 3.0697, lng: 101.5037 })}>Tap the fake map</button>
    </div>
  ),
}));

/** Fills step 1, optionally pins the machine, then fills 3 valid slots and saves. */
async function addMachine(pinIt: boolean) {
  const user = userEvent.setup();
  render(
    <LanguageProvider>
      <AddMachineWizard ownerId="owner-1" existingMachineCount={0} onSaved={() => undefined} />
    </LanguageProvider>,
  );
  fireEvent.change(screen.getByLabelText("Machine name"), { target: { value: "VM Library" } });
  fireEvent.change(screen.getByLabelText("Location"), { target: { value: "Blok A, UiTM Shah Alam" } });
  expect(screen.getByRole("group", { name: "Pin on the map (optional)" })).toBeInTheDocument();
  // The place search starts from the location the owner typed.
  expect(screen.getByLabelText("Search for the place")).toHaveValue("Blok A, UiTM Shah Alam");
  if (pinIt) await user.click(await screen.findByRole("button", { name: "Tap the fake map" }));
  await user.click(screen.getByRole("button", { name: "Next" }));

  screen.getAllByLabelText("Product name").forEach((input, index) => {
    fireEvent.change(input, { target: { value: `Item ${index + 1}` } });
  });
  screen.getAllByLabelText("Stock now (units)").forEach((input) => fireEvent.change(input, { target: { value: "5" } }));
  screen.getAllByLabelText("Buy price (RM)").forEach((input) => fireEvent.change(input, { target: { value: "1.20" } }));
  screen.getAllByLabelText("Sell price (RM)").forEach((input) => fireEvent.change(input, { target: { value: "2.50" } }));
  await user.click(screen.getByRole("button", { name: "Save machine" }));
  await waitFor(() => expect(mocks.createMachineWithSlots).toHaveBeenCalledTimes(1));
  return mocks.createMachineWithSlots.mock.calls[0][1];
}

describe("Pin a new machine on the map when adding it", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.createMachineWithSlots.mockResolvedValue("new-machine-id");
  });

  it("saves the pin with the new machine", async () => {
    const input = await addMachine(true);
    expect(input).toMatchObject({ name: "VM Library", location_name: "Blok A, UiTM Shah Alam", lat: 3.0697, lng: 101.5037 });
  });

  it("still saves the machine when the owner skips the pin", async () => {
    const input = await addMachine(false);
    expect(input).toMatchObject({ lat: null, lng: null });
  });
});
