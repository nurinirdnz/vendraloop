import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PinnedMachine } from "../features/fleet/OwnerMachinesMap";
import { OwnerFleetPanel } from "../features/fleet/OwnerFleetPanel";
import { LanguageProvider } from "../i18n/LanguageContext";
import type { LatLng } from "../lib/geocode";
import type { MachineWithSlots } from "../lib/supabase";

const mocks = vi.hoisted(() => ({ listOwnerMachines: vi.fn(), setMachineLocation: vi.fn() }));

vi.mock("../lib/supabase", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/supabase")>()),
  listOwnerMachines: mocks.listOwnerMachines,
  setMachineLocation: mocks.setMachineLocation,
}));
vi.mock("../features/fleet/OwnerMachinesMap", () => ({
  OwnerMachinesMap: ({ machines }: { machines: PinnedMachine[] }) => (
    <ul aria-label="Fake map pins">
      {machines.map((machine) => <li key={machine.id}>{`${machine.name} @ ${machine.lat},${machine.lng}`}</li>)}
    </ul>
  ),
}));
vi.mock("../features/machines/PinMap", () => ({
  PinMap: ({ onPick, label }: { onPick: (point: LatLng) => void; label: string }) => (
    <div role="region" aria-label={label}>
      <button type="button" onClick={() => onPick({ lat: 3.0811, lng: 101.5222 })}>Tap the fake map</button>
    </div>
  ),
}));

function machine(id: string, name: string, pin: LatLng | null): MachineWithSlots {
  return {
    id,
    machine_code: id.toUpperCase(),
    name,
    location_name: `${name} lobby`,
    district: "Shah Alam",
    status: "active",
    created_at: "2026-12-01T00:00:00Z",
    stock_checked_at: "2026-12-01T00:00:00Z",
    lat: pin?.lat ?? null,
    lng: pin?.lng ?? null,
    slots: [],
  };
}

const PINNED = machine("vm-01", "Library machine", { lat: 3.0697, lng: 101.5037 });
const UNPINNED = machine("vm-02", "Office machine", null);

function renderPanel(language: "en" | "ms" = "en") {
  return render(<LanguageProvider initialLanguage={language}><OwnerFleetPanel /></LanguageProvider>);
}

describe("Fleet map shows the owner's own machines", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.setMachineLocation.mockResolvedValue(undefined);
  });

  it("keeps the map visible while announcing that fresh machine data is loading", async () => {
    let finishRefresh!: (machines: MachineWithSlots[]) => void;
    const refresh = new Promise<MachineWithSlots[]>((resolve) => { finishRefresh = resolve; });
    mocks.listOwnerMachines.mockResolvedValueOnce([PINNED]).mockReturnValueOnce(refresh);
    const { rerender } = renderPanel();
    const map = await screen.findByRole("list", { name: "Fake map pins" });

    rerender(<LanguageProvider initialLanguage="en"><OwnerFleetPanel refreshKey={1} /></LanguageProvider>);
    const loading = screen.getByText(/Loading your machines/);
    expect(loading).toHaveAttribute("role", "status");
    expect(screen.getByRole("list", { name: "Fake map pins" })).toBe(map);

    await act(async () => finishRefresh([{ ...PINNED, name: "Library Annex" }]));
    expect(map).toHaveTextContent("Library Annex");
    expect(loading).not.toBeInTheDocument();
  });

  it("puts only pinned machines on the map and marks the rest as not on the map", async () => {
    mocks.listOwnerMachines.mockResolvedValue([PINNED, UNPINNED]);
    renderPanel();

    const pins = await screen.findByRole("list", { name: "Fake map pins" });
    expect(within(pins).getAllByRole("listitem").map((item) => item.textContent)).toEqual([
      "Library machine @ 3.0697,101.5037",
    ]);
    expect(screen.getByText("On the map")).toBeInTheDocument();
    expect(screen.getByText("Not on the map yet")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Change location" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Set location" })).toBeInTheDocument();
  });

  it("puts the machine list in a dropdown: closed when all are pinned, open when one still needs a pin", async () => {
    mocks.listOwnerMachines.mockResolvedValueOnce([PINNED]).mockResolvedValueOnce([PINNED, UNPINNED]);
    const first = renderPanel();

    const allPinned = (await screen.findByText("Machine locations (1)")).closest("details") as HTMLDetailsElement;
    expect(allPinned.open).toBe(false);
    expect(within(allPinned).getByText("On the map: 1 · Not on the map yet: 0")).toBeInTheDocument();
    first.unmount();

    renderPanel();
    const oneLeft = (await screen.findByText("Machine locations (2)")).closest("details") as HTMLDetailsElement;
    expect(oneLeft.open).toBe(true);
    expect(within(oneLeft).getByText("On the map: 1 · Not on the map yet: 1")).toBeInTheDocument();
  });

  it("pins a machine: search box starts from its saved location, tap the map, save", async () => {
    mocks.listOwnerMachines
      .mockResolvedValueOnce([PINNED, UNPINNED])
      .mockResolvedValueOnce([PINNED, { ...UNPINNED, lat: 3.0811, lng: 101.5222 }]);
    const user = userEvent.setup();
    renderPanel();

    await user.click(await screen.findByRole("button", { name: "Set location" }));
    expect(screen.getByLabelText("Search for the place")).toHaveValue("Office machine lobby");
    // Only one map at a time: the overview map steps aside while pinning.
    expect(screen.queryByRole("list", { name: "Fake map pins" })).not.toBeInTheDocument();
    const save = screen.getByRole("button", { name: "Save location" });
    expect(save).toBeDisabled();
    await user.click(await screen.findByRole("button", { name: "Tap the fake map" }));
    await user.click(save);

    expect(mocks.setMachineLocation).toHaveBeenCalledWith("vm-02", 3.0811, 101.5222);
    expect(await screen.findByText("Location saved for Office machine.")).toBeInTheDocument();
    // After saving, the overview map comes back with the new pin.
    expect(await screen.findByText("Office machine @ 3.0811,101.5222")).toBeInTheDocument();
    expect(mocks.listOwnerMachines).toHaveBeenCalledTimes(2);
  });

  it("keeps the picker open with a message when saving fails", async () => {
    mocks.listOwnerMachines.mockResolvedValue([UNPINNED]);
    mocks.setMachineLocation.mockRejectedValue(new Error("network"));
    const user = userEvent.setup();
    renderPanel();

    await user.click(await screen.findByRole("button", { name: "Set location" }));
    await user.click(await screen.findByRole("button", { name: "Tap the fake map" }));
    await user.click(screen.getByRole("button", { name: "Save location" }));
    expect(await screen.findByText("We couldn't save the location. Please try again.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save location" })).toBeEnabled();
  });

  it("explains when no machine is pinned yet, and when there are no machines", async () => {
    mocks.listOwnerMachines.mockResolvedValueOnce([UNPINNED]);
    const { unmount } = renderPanel();
    expect(
      await screen.findByText("None of your machines are on the map yet. Press Set location below to pin each one."),
    ).toBeInTheDocument();
    unmount();

    mocks.listOwnerMachines.mockResolvedValueOnce([]);
    renderPanel();
    expect(await screen.findByText(/You have no machines yet\./)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Go to Machines" })).toHaveAttribute("href", "/machines");
  });

  it("works in Bahasa Melayu", async () => {
    mocks.listOwnerMachines.mockResolvedValue([UNPINNED]);
    renderPanel("ms");
    expect(await screen.findByRole("heading", { name: "Mesin anda di peta" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Tetapkan lokasi" })).toBeInTheDocument();
    expect(screen.getByText("Belum ada di peta")).toBeInTheDocument();
  });
});
