import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LocationPicker } from "../features/machines/LocationPicker";
import { LanguageProvider } from "../i18n/LanguageContext";
import type { LatLng } from "../lib/geocode";

vi.mock("../features/machines/PinMap", () => ({
  PinMap: ({ value, onPick, label }: { value: LatLng | null; onPick: (point: LatLng) => void; label: string }) => (
    <div role="region" aria-label={label}>
      <button type="button" onClick={() => onPick({ lat: 3.0711, lng: 101.5012 })}>Tap the fake map</button>
      {value && <span>{`pin at ${value.lat},${value.lng}`}</span>}
    </div>
  ),
}));

/** Holds the pin like a parent form does, and records submits of the surrounding form. */
function Harness({ onSubmit = vi.fn(), language = "en" as "en" | "ms" }) {
  const [pin, setPin] = useState<LatLng | null>(null);
  return (
    <LanguageProvider initialLanguage={language}>
      <form onSubmit={(event) => { event.preventDefault(); onSubmit(); }}>
        <LocationPicker idPrefix="test" suggestedQuery="Blok A, UiTM Shah Alam" value={pin} onChange={setPin} />
      </form>
    </LanguageProvider>
  );
}

describe("LocationPicker", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("searches the typed location, and picking a place drops the pin there", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json([
      { display_name: "Universiti Teknologi MARA, Shah Alam", lat: "3.0697", lon: "101.5037" },
    ]));
    const user = userEvent.setup();
    render(<Harness />);

    expect(screen.getByLabelText("Search for the place")).toHaveValue("Blok A, UiTM Shah Alam");
    expect(screen.getByText("No pin yet.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Search" }));
    await user.click(await screen.findByRole("button", { name: "Universiti Teknologi MARA, Shah Alam" }));

    expect(await screen.findByText("pin at 3.0697,101.5037")).toBeInTheDocument();
    expect(screen.getByText("Pin placed.")).toBeInTheDocument();
    expect(new URL(String(fetchSpy.mock.calls[0][0])).searchParams.get("q")).toBe("Blok A, UiTM Shah Alam");
  });

  it("lets the owner tap the map to place or move the pin", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(await screen.findByRole("button", { name: "Tap the fake map" }));
    expect(screen.getByText("pin at 3.0711,101.5012")).toBeInTheDocument();
  });

  it("searches on Enter without submitting the form around it", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json([]));
    const onSubmit = vi.fn();
    const user = userEvent.setup();
    render(<Harness onSubmit={onSubmit} />);

    const box = screen.getByLabelText("Search for the place");
    await user.clear(box);
    await user.type(box, "Tempat yang tiada{Enter}");
    expect(await screen.findByText("No places found. Try the building or area name, or tap the map.")).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("says when search is down, and the map still works", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("offline"));
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(screen.getByRole("button", { name: "Search" }));
    expect(
      await screen.findByText("We couldn't search right now. You can still tap the map to place the pin."),
    ).toBeInTheDocument();
  });

  it("uses the phone's location, and explains when it cannot", async () => {
    const getCurrentPosition = vi.fn()
      .mockImplementationOnce((success: PositionCallback) =>
        success({ coords: { latitude: 3.08, longitude: 101.55 } } as GeolocationPosition))
      .mockImplementationOnce((_success: PositionCallback, failure: PositionErrorCallback) =>
        failure({ code: 1 } as GeolocationPositionError));
    Object.defineProperty(navigator, "geolocation", { value: { getCurrentPosition }, configurable: true });
    const user = userEvent.setup();
    render(<Harness />);

    await user.click(screen.getByRole("button", { name: "Use my current location" }));
    expect(await screen.findByText("pin at 3.08,101.55")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Use my current location" }));
    expect(
      screen.getByText("We couldn't get your location. Search for the place or tap the map instead."),
    ).toBeInTheDocument();
  });

  it("works in Bahasa Melayu", async () => {
    render(<Harness language="ms" />);
    expect(screen.getByLabelText("Cari tempat")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Guna lokasi semasa saya" })).toBeInTheDocument();
    expect(await screen.findByRole("region", { name: "Peta untuk meletakkan pin mesin" })).toBeInTheDocument();
  });
});
