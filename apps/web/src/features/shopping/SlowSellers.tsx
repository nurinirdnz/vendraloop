import { useId, useState } from "react";
import { ChevronDown, Lightbulb, Search, X } from "lucide-react";
import { Card } from "../../components/Card";
import { useLanguage } from "../../i18n/LanguageContext";
import { cn } from "../../lib/cn";
import { formatText } from "../../lib/format";
import type { SlowSellerTip } from "../../lib/shopping";

/** How the slow sellers are grouped: one row per product, or one row per machine. */
export type SlowGroupBy = "product" | "machine";

/** Below this many items a day (units/day) the row says "almost none sold" instead of "about 0". */
const ALMOST_NONE_PER_DAY = 0.05;

/** One group row: a product (with the machines it is slow at) or a machine (with its slow products). */
export interface SlowGroup {
  name: string;
  tips: SlowSellerTip[];
}

/**
 * Filters slow sellers by a search (product or machine name, any case) and
 * groups them. Groups with the most slow items come first, then A to Z;
 * inside a group the slowest item comes first.
 */
export function groupSlowSellers(tips: SlowSellerTip[], groupBy: SlowGroupBy, query: string): SlowGroup[] {
  const needle = query.trim().toLocaleLowerCase();
  const matches = needle
    ? tips.filter((tip) =>
      tip.productName.toLocaleLowerCase().includes(needle) || tip.machineName.toLocaleLowerCase().includes(needle))
    : tips;

  const groups = new Map<string, SlowSellerTip[]>();
  for (const tip of matches) {
    const name = groupBy === "product" ? tip.productName : tip.machineName;
    groups.set(name, [...(groups.get(name) ?? []), tip]);
  }
  return [...groups.entries()]
    .map(([name, rows]) => ({ name, tips: [...rows].sort((a, b) => a.unitsPerDay - b.unitsPerDay) }))
    .sort((a, b) => b.tips.length - a.tips.length || a.name.localeCompare(b.name));
}

/**
 * "Slow sellers" on the Restock page: items that sell less than 1 a day while
 * still at least half full. The swap advice is said once; items are grouped by
 * product (default) or by machine, each group a closed row that opens to show
 * where it is slow and roughly how many sell a day. A search box narrows the
 * list by product or machine name; a search opens the matching groups.
 */
export function SlowSellers({ tips }: { tips: SlowSellerTip[] }) {
  const { language, t } = useLanguage();
  const copy = t.shopping;
  const id = useId();
  const [groupBy, setGroupBy] = useState<SlowGroupBy>("product");
  const [query, setQuery] = useState("");
  const isSearching = query.trim().length > 0;
  const groups = groupSlowSellers(tips, groupBy, query);
  const shown = groups.reduce((sum, group) => sum + group.tips.length, 0);
  const number = new Intl.NumberFormat(language === "ms" ? "ms-MY" : "en-MY", { maximumFractionDigits: 1 });
  const machineCount = new Set(tips.map((tip) => tip.machineName)).size;

  const rate = (unitsPerDay: number): string =>
    unitsPerDay < ALMOST_NONE_PER_DAY
      ? copy.slowRateNone
      : formatText(copy.slowRate, { count: number.format(unitsPerDay) });

  /** "slow at 5 machines" for a product group, "3 slow items" for a machine group. */
  const groupCount = (count: number): string =>
    groupBy === "product"
      ? count === 1 ? copy.slowAtMachinesOne : formatText(copy.slowAtMachines, { count })
      : count === 1 ? copy.slowItemsOne : formatText(copy.slowItems, { count });

  const toggleButton = (value: SlowGroupBy, label: string) => (
    <button
      type="button"
      aria-pressed={groupBy === value}
      onClick={() => setGroupBy(value)}
      className={cn(
        "inline-flex min-h-11 cursor-pointer items-center rounded-md px-3 text-sm font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
        groupBy === value ? "bg-primary text-white" : "text-ink hover:bg-slate-100",
      )}
    >
      {label}
    </button>
  );

  return (
    <Card>
      <div>
        <div className="flex items-center gap-2.5">
          <Lightbulb className="h-5 w-5 text-accent" aria-hidden="true" />
          <h2 id={`${id}-title`} className="text-lg font-bold leading-tight tracking-tight text-ink">
            {copy.slowTitle}
          </h2>
        </div>
        <p className="mt-1 max-w-prose text-sm leading-relaxed text-muted">
          {tips.length === 1 ? copy.slowSummaryOne
            : formatText(machineCount === 1 ? copy.slowSummaryOneMachine : copy.slowSummary, { items: tips.length, machines: machineCount })}{" "}
          {copy.slowHint}
        </p>

        <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="min-w-0 flex-1 sm:max-w-sm">
            <label htmlFor={`${id}-search`} className="block text-sm font-medium text-ink">
              {copy.slowSearchLabel}
            </label>
            <div className="relative mt-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden="true" />
              <input
                id={`${id}-search`}
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                className="min-h-11 w-full rounded-md border border-border bg-surface py-2 pl-9 pr-11 text-base text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary [&::-webkit-search-cancel-button]:hidden"
              />
              {isSearching && (
                <button
                  type="button"
                  onClick={() => setQuery("")}
                  aria-label={copy.slowClear}
                  className="absolute right-0 top-0 inline-flex h-11 w-11 cursor-pointer items-center justify-center rounded-md text-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>
          <div role="group" aria-label={copy.slowGroupBy} className="flex gap-1 self-start rounded-lg border border-border p-1 sm:self-auto">
            {toggleButton("product", copy.slowByProduct)}
            {toggleButton("machine", copy.slowByMachine)}
          </div>
        </div>

        <p role="status" className="mt-3 text-xs text-muted">
          {isSearching
            ? shown === 0
              ? formatText(copy.slowNoMatch, { query: query.trim() })
              : formatText(copy.slowShowing, { shown, total: tips.length })
            : ""}
        </p>

        {groups.length > 0 && (
          <ul className="mt-2 divide-y divide-border rounded-md border border-border">
            {groups.map((group) => (
              // A search remounts the rows open so the matches are visible straight away.
              <li key={`${groupBy}-${group.name}-${isSearching ? "open" : "closed"}`}>
                <details open={isSearching}>
                  <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 px-3 py-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary [&::-webkit-details-marker]:hidden">
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-semibold text-ink">{group.name}</span>
                      <span className="block text-xs text-muted">{groupCount(group.tips.length)}</span>
                    </span>
                    <ChevronDown className="h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
                  </summary>
                  <ul className="space-y-1 px-3 pb-3">
                    {group.tips.map((tip) => (
                      <li key={tip.key} className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm">
                        <span className="min-w-0 text-ink">
                          {groupBy === "product" ? tip.machineName : tip.productName}
                        </span>
                        <span className="text-xs tabular-nums text-muted">{rate(tip.unitsPerDay)}</span>
                      </li>
                    ))}
                  </ul>
                </details>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Card>
  );
}
