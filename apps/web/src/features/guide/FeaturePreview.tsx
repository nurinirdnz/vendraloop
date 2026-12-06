import { useId, useState } from "react";
import {
  Bell, CalendarClock, ChevronDown, CupSoda, Minus, Plus, QrCode, ShoppingBasket,
} from "lucide-react";
import { useLanguage } from "../../i18n/LanguageContext";
import type { TranslationDictionary } from "../../i18n/en";
import { cn } from "../../lib/cn";
import { formatText } from "../../lib/format";

export type GuideTool = "stock" | "visit" | "restock" | "problems" | "fleet" | "insights";
type PreviewCopy = TranslationDictionary["guidePreview"];

const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";
const CONTROL = `min-h-11 cursor-pointer rounded-lg border border-border bg-surface text-sm font-semibold text-ink motion-safe:transition-colors hover:border-primary ${FOCUS}`;
const ICON_CONTROL = `${CONTROL} flex w-11 shrink-0 items-center justify-center disabled:cursor-default disabled:border-border disabled:opacity-50`;
const SELECTED = "border-primary bg-primary-soft text-primary";
const STOCK_CAPACITY = 10;
const ROUTE_STOPS = [
  { left: "18%", top: "67%", label: "cafe", detail: "refill" },
  { left: "50%", top: "34%", label: "library", detail: "cooling" },
  { left: "82%", top: "62%", label: "office", detail: "refill" },
] as const;
const SALES = [6, 11, 8];
const MAX_SALES = Math.max(...SALES);

/** A bounded sample counter with one visible mark per unit of capacity. */
function StockPreview({ copy }: { copy: PreviewCopy }) {
  const [count, setCount] = useState(6);

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <button type="button" className={ICON_CONTROL} aria-label={copy.removeStock}
          disabled={count === 0} onClick={() => setCount(count - 1)}>
          <Minus className="size-5" aria-hidden="true" />
        </button>
        <p role="status" className="min-w-0 text-center text-sm font-semibold tabular-nums">
          {formatText(copy.stockLevel, { count, capacity: STOCK_CAPACITY })}
        </p>
        <button type="button" className={ICON_CONTROL} aria-label={copy.addStock}
          disabled={count === STOCK_CAPACITY} onClick={() => setCount(count + 1)}>
          <Plus className="size-5" aria-hidden="true" />
        </button>
      </div>
      <div aria-hidden="true" className="grid grid-cols-10 gap-1">
        {Array.from({ length: STOCK_CAPACITY }, (_, index) => (
          <span key={index} className={cn(
            "h-4 rounded-sm border motion-safe:transition-colors",
            index < count ? "border-primary bg-primary" : "border-border bg-surface",
          )} />
        ))}
      </div>
    </div>
  );
}

/** Previews two example appointments and what to bring to each. */
function VisitPreview({ copy }: { copy: PreviewCopy }) {
  const visits = [
    { machine: copy.cafe, day: copy.tomorrow, quantity: 8 },
    { machine: copy.library, day: copy.inThreeDays, quantity: 4 },
  ];
  const [active, setActive] = useState(0);
  const { day, quantity } = visits[active];

  return (
    <div className="space-y-2">
      <div className="grid grid-cols-2 gap-1.5">
        {visits.map(({ machine }, index) => (
          <button key={machine} type="button" aria-pressed={active === index}
            className={cn(CONTROL, "min-w-0 wrap-anywhere px-1.5", active === index && SELECTED)}
            onClick={() => setActive(index)}>
            {machine}
          </button>
        ))}
      </div>
      <div role="status" className="flex items-center gap-2.5 rounded-lg border border-border bg-surface px-2.5 py-2">
        <CalendarClock className="size-6 shrink-0 text-primary" aria-hidden="true" />
        <div className="min-w-0">
          <p className="text-sm font-bold">{day}</p>
          <p className="text-xs text-muted">{formatText(copy.bringBottles, { count: quantity })}</p>
        </div>
      </div>
    </div>
  );
}

/** A sample packing checklist using native controls, with no persisted state. */
function RestockPreview({ copy }: { copy: PreviewCopy }) {
  return (
    <div className="space-y-1.5">
      {[{ label: copy.packWater, Icon: CupSoda }, { label: copy.packSnacks, Icon: ShoppingBasket }].map(({ label, Icon }) => (
        <label key={label} className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-border bg-surface px-2.5 text-sm">
          <Icon className="size-4 shrink-0 text-primary" aria-hidden="true" />
          <span className="min-w-0 flex-1">{label}</span>
          <input type="checkbox" className={`size-4 shrink-0 accent-primary ${FOCUS}`} />
        </label>
      ))}
    </div>
  );
}

/** Uses a QR icon rather than a scannable code to show a sample customer report. */
function ProblemsPreview({ copy }: { copy: PreviewCopy }) {
  const [isOpen, setIsOpen] = useState(false);
  const reportId = useId();

  return (
    <div className="space-y-2">
      <div className="flex min-w-0 items-center gap-2.5">
        <QrCode className="size-12 shrink-0 rounded-lg border border-border bg-surface p-1.5 text-ink" aria-hidden="true" />
        <button type="button" aria-expanded={isOpen} aria-controls={reportId}
          onClick={() => setIsOpen(!isOpen)} className={`${CONTROL} min-w-0 px-2`}>
          <Bell className="mr-1 inline size-4 text-primary" aria-hidden="true" />
          {copy.previewReport}
          <ChevronDown className={cn("ml-1 inline size-4 motion-safe:transition-transform", isOpen && "rotate-180")} aria-hidden="true" />
        </button>
      </div>
      <div id={reportId} className="min-h-10" aria-live="polite">
        {isOpen && (
          <p className="rounded-lg border border-border bg-surface px-2.5 py-2 text-xs">
            <span className="font-bold">{copy.newReport}</span>{" · "}{copy.reportIssue}
          </p>
        )}
      </div>
    </div>
  );
}

/** The numbered controls on this sketch reveal the reason for each stop. */
function FleetPreview({ copy }: { copy: PreviewCopy }) {
  const [active, setActive] = useState(0);
  const { label, detail } = ROUTE_STOPS[active];

  return (
    <div className="space-y-1.5">
      <div className="relative h-24 rounded-lg border border-border bg-surface">
        <svg aria-hidden="true" viewBox="0 0 100 100" preserveAspectRatio="none"
          className="pointer-events-none absolute inset-0 size-full">
          <path d="M0 45h100M0 82h100M34 0v100M67 0v100" fill="none" strokeWidth="1" className="stroke-border" />
          <path d="M18 67 Q32 63 35 45 T50 34 Q63 25 68 44 T82 62" fill="none"
            strokeWidth="2.2" strokeDasharray="4 3" vectorEffect="non-scaling-stroke" className="stroke-primary" />
        </svg>
        {ROUTE_STOPS.map(({ left, top }, index) => (
          <button key={left} type="button" style={{ left, top }} aria-pressed={active === index}
            aria-label={formatText(copy.showStop, { count: index + 1 })}
            onClick={() => setActive(index)}
            className={cn(CONTROL, "absolute w-11 -translate-x-1/2 -translate-y-1/2 rounded-full",
              active === index && "border-primary bg-primary text-white")}>
            {index + 1}
          </button>
        ))}
      </div>
      <p role="status" className="text-xs text-muted">
        <span className="font-bold text-ink">{copy[label]}</span>{" · "}{copy[detail]}
      </p>
    </div>
  );
}

/** A small selectable sales chart built from local example counts. */
function InsightsPreview({ copy }: { copy: PreviewCopy }) {
  const [active, setActive] = useState(0);
  const days = [copy.monday, copy.tuesday, copy.wednesday];

  return (
    <div className="space-y-1.5">
      <div className="grid grid-cols-3 gap-2">
        {SALES.map((count, index) => (
          <button key={days[index]} type="button" aria-pressed={active === index}
            aria-label={formatText(copy.salesOnDay, { day: days[index], count })}
            onClick={() => setActive(index)}
            className={cn(CONTROL, "flex min-w-0 flex-col items-center justify-end gap-1 p-1.5", active === index && SELECTED)}>
            <span aria-hidden="true" className="flex h-12 w-full items-end justify-center">
              <span className={cn("w-2/3 max-w-8 rounded-t-md motion-safe:transition-colors",
                active === index ? "bg-primary" : "border border-primary/50 bg-primary-soft")}
                style={{ height: `${(count / MAX_SALES) * 100}%` }} />
            </span>
            <span className="text-xs">{days[index]}</span>
          </button>
        ))}
      </div>
      <p role="status" className="text-xs font-medium text-muted">
        {formatText(copy.salesOnDay, { day: days[active], count: SALES[active] })}
      </p>
    </div>
  );
}

const PREVIEWS = {
  stock: StockPreview,
  visit: VisitPreview,
  restock: RestockPreview,
  problems: ProblemsPreview,
  fleet: FleetPreview,
  insights: InsightsPreview,
};

/** A labelled sample illustration. All interactions stay inside this component tree. */
export function FeaturePreview({ tool }: { tool: GuideTool }) {
  const { t } = useLanguage();
  const copy = t.guidePreview;
  const Preview = PREVIEWS[tool];

  return (
    <div role="group" aria-label={formatText(copy.sampleOf, { feature: t.guide[`${tool}Title`] })}
      data-sample="true" className="min-w-0 space-y-2.5 rounded-xl border border-primary/20 bg-canvas p-2.5 sm:p-3">
      <p className="flex items-center gap-1.5 text-xs font-semibold text-primary">
        <span aria-hidden="true" className="size-1.5 rounded-full bg-primary" />
        {copy.sample}
      </p>
      <Preview copy={copy} />
    </div>
  );
}
