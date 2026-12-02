export type SlotStatus = "healthy" | "low" | "empty";

/** A slot is "low" at or below 30% of its capacity. */
export const LOW_STOCK_RATIO = 0.3;

/** Classifies a slot as Healthy, Low or Empty from its stock and capacity. */
export function getSlotStatus(stock: number, capacity: number): SlotStatus {
  if (stock <= 0) {
    return "empty";
  }
  if (capacity > 0 && stock / capacity <= LOW_STOCK_RATIO) {
    return "low";
  }
  return "healthy";
}
