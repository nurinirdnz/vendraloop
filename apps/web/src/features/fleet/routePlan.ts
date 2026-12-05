/** Builds an official Waze deep link for turn-by-turn navigation to GPS coordinates. */
export function buildWazeUrl(lat: number, lng: number): string {
  const coords = `${lat.toFixed(6)},${lng.toFixed(6)}`;
  return `https://waze.com/ul?ll=${encodeURIComponent(coords)}&navigate=yes`;
}
