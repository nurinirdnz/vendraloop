import { useEffect, useState } from "react";
import { localDateString } from "../decision/nextVisit";

/** Which boxes are ticked for one product. */
export interface ItemTicks {
  bought: boolean;
  packed: boolean;
}

export type TickField = keyof ItemTicks;

const STORAGE_PREFIX = "vendraloop.shopping.";

/** Reads today's saved ticks; returns an empty set if nothing is saved or storage is blocked. */
function readTicks(storageKey: string): Record<string, ItemTicks> {
  try {
    const raw = window.localStorage.getItem(storageKey);
    return raw ? (JSON.parse(raw) as Record<string, ItemTicks>) : {};
  } catch {
    return {};
  }
}

/**
 * Remembers the Bought / Packed ticks for today's shopping run on this phone
 * (localStorage, one entry per day), so they survive switching to WhatsApp and
 * back or a page refresh. A new day starts with a fresh list.
 */
export function useShoppingTicks(): {
  ticks: Record<string, ItemTicks>;
  toggle: (itemKey: string, field: TickField) => void;
} {
  const storageKey = `${STORAGE_PREFIX}${localDateString()}`;
  const [ticks, setTicks] = useState<Record<string, ItemTicks>>(() => readTicks(storageKey));

  useEffect(() => {
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(ticks));
    } catch {
      // Storage can be blocked (private mode); ticks then last until the page closes.
    }
  }, [storageKey, ticks]);

  const toggle = (itemKey: string, field: TickField): void => {
    setTicks((current) => {
      const item = current[itemKey] ?? { bought: false, packed: false };
      return { ...current, [itemKey]: { ...item, [field]: !item[field] } };
    });
  };

  return { ticks, toggle };
}
