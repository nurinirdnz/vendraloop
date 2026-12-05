import { formatText } from "../../lib/format";

/**
 * How old a machine's stock numbers are, for the "Stock checked …" line and
 * the "check the stock before you plan a refill" warning (team feedback #8).
 */

/**
 * Stock counted this many calendar days ago or more is treated as out of date
 * (days). Owners usually visit a machine every 2 to 3 days, so a count older
 * than that has likely missed sales or a refill by someone else.
 */
export const STOCK_STALE_AFTER_DAYS = 3;

const MS_PER_DAY = 86_400_000;

/** Midnight (local time) of the day that `date` falls on. */
function startOfLocalDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

/** How long ago the stock was checked. */
export interface StockAge {
  /** Whole calendar days since the check (0 = today, 1 = yesterday). Never below 0. */
  daysAgo: number;
  /** True when `daysAgo >= STOCK_STALE_AFTER_DAYS`. */
  isStale: boolean;
}

/**
 * Works out the stock age from the saved check time. Counts calendar days in
 * the owner's own time zone, so a check at 11 pm last night is "yesterday".
 * Returns null when the time cannot be read (shown as "not available", never as 0).
 */
export function getStockAge(checkedAtIso: string | null | undefined, now: Date = new Date()): StockAge | null {
  if (!checkedAtIso) {
    return null;
  }
  const checkedAt = new Date(checkedAtIso);
  if (Number.isNaN(checkedAt.getTime())) {
    return null;
  }
  const daysAgo = Math.max(
    0,
    Math.round((startOfLocalDay(now).getTime() - startOfLocalDay(checkedAt).getTime()) / MS_PER_DAY),
  );
  return { daysAgo, isStale: daysAgo >= STOCK_STALE_AFTER_DAYS };
}

/** Translated words used by `describeStockChecked`. */
export interface StockCheckedCopy {
  /** e.g. "Stock checked today, {time}" */
  today: string;
  /** e.g. "Stock checked yesterday, {time}" */
  yesterday: string;
  /** e.g. "Stock checked {days} days ago" */
  daysAgo: string;
  /** e.g. "Stock check time not available" */
  unknown: string;
}

/**
 * Plain words for when the stock was checked, e.g. "Stock checked today, 9:05 am"
 * or "Stock checked 4 days ago". `locale` is "en-MY" or "ms-MY".
 */
export function describeStockChecked(
  checkedAtIso: string | null | undefined,
  copy: StockCheckedCopy,
  locale: string,
  now: Date = new Date(),
): string {
  const age = getStockAge(checkedAtIso, now);
  if (!age || !checkedAtIso) {
    return copy.unknown;
  }
  const time = new Intl.DateTimeFormat(locale, { hour: "numeric", minute: "2-digit" }).format(
    new Date(checkedAtIso),
  );
  if (age.daysAgo === 0) {
    return formatText(copy.today, { time });
  }
  if (age.daysAgo === 1) {
    return formatText(copy.yesterday, { time });
  }
  return formatText(copy.daysAgo, { days: age.daysAgo });
}

/** A machine whose stock numbers may be out of date. */
export interface StaleMachine {
  id: string;
  name: string;
  /** Calendar days since the stock was last checked (days). */
  daysAgo: number;
}

/**
 * Picks the machines whose stock was checked `STOCK_STALE_AFTER_DAYS` or more
 * days ago, oldest check first. Machines with an unreadable time are left out
 * (we only warn when we know the count is old).
 */
export function findStaleMachines(
  machines: { id: string; name: string; stock_checked_at: string }[],
  now: Date = new Date(),
): StaleMachine[] {
  return machines
    .map((machine) => ({ machine, age: getStockAge(machine.stock_checked_at, now) }))
    .filter(({ age }) => age?.isStale === true)
    .map(({ machine, age }) => ({ id: machine.id, name: machine.name, daysAgo: age?.daysAgo ?? 0 }))
    .sort((first, second) => second.daysAgo - first.daysAgo);
}
