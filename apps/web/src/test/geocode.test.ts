import { afterEach, describe, expect, it, vi } from "vitest";
import { isValidLatLng, searchPlaces } from "../lib/geocode";

describe("searchPlaces", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("searches places in Malaysia and returns usable suggestions only", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json([
      { display_name: "UiTM Shah Alam, Selangor", lat: "3.0697", lon: "101.5037" },
      { display_name: "Broken row", lat: "not-a-number", lon: "101" },
      { lat: "3.1", lon: "101.6" },
    ]));

    const results = await searchPlaces("  UiTM Shah Alam ", "ms");

    expect(results).toEqual([{ label: "UiTM Shah Alam, Selangor", lat: 3.0697, lng: 101.5037 }]);
    const url = new URL(String(fetchSpy.mock.calls[0][0]));
    expect(url.origin + url.pathname).toBe("https://nominatim.openstreetmap.org/search");
    expect(url.searchParams.get("q")).toBe("UiTM Shah Alam");
    expect(url.searchParams.get("countrycodes")).toBe("my");
    expect(url.searchParams.get("limit")).toBe("5");
    expect(url.searchParams.get("accept-language")).toBe("ms,en");
  });

  it("does not search for empty text", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    expect(await searchPlaces("   ", "en")).toEqual([]);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("throws when the search service fails, so the page can say so", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("busy", { status: 429 }));
    await expect(searchPlaces("Klang", "en")).rejects.toThrow();
  });
});

describe("isValidLatLng", () => {
  it.each([
    [{ lat: 3.07, lng: 101.5 }, true],
    [{ lat: 91, lng: 101 }, false],
    [{ lat: 3, lng: 181 }, false],
    [{ lat: Number.NaN, lng: 101 }, false],
    [null, false],
  ])("checks %j", (point, expected) => {
    expect(isValidLatLng(point)).toBe(expected);
  });
});
