import { useState, type CSSProperties } from "react";
import {
  BarChart3, CalendarClock, CheckCircle2, Package, PackageX, ShoppingBasket, Wallet, Wrench, type LucideIcon,
} from "lucide-react";
import { useLanguage } from "../../i18n/LanguageContext";
import { cn } from "../../lib/cn";
import { formatText } from "../../lib/format";

type CompareView = "machineApp" | "vendraloop";

/** One line on the sample phone screen: an icon (with its colour) and the words that carry the meaning. */
interface ScreenLine {
  icon: LucideIcon;
  colour: string;
  text: string;
}

const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";
const TOGGLE = `min-h-11 min-w-0 cursor-pointer wrap-anywhere rounded-md px-2 text-sm font-semibold motion-safe:transition-colors ${FOCUS}`;
const TOGGLE_ON = "bg-surface text-primary shadow-[0_1px_2px_rgb(11_11_31/0.08)]";
const TOGGLE_OFF = "text-muted hover:text-ink";

/**
 * "Already have a machine app?" comparison, shared by guest Home and
 * "How VendraLoop works". Two buttons switch a sample phone screen between
 * what a typical machine app shows (what sold, what is left) and what
 * VendraLoop adds (when to visit, what to buy, the cost, what to fix).
 *
 * - Every number is example data: the screen is marked `data-sample="true"`
 *   and labelled "Example only". No network calls, nothing is saved.
 * - Each switch replays a one-shot rise-in (`.panel-swap`), opacity and
 *   transform only; it stands still under `prefers-reduced-motion`.
 * - The caller supplies the heading and intro text, so each page keeps its
 *   own heading level and layout.
 */
export function MachineAppCompare() {
  const { t } = useLanguage();
  const copy = t.machineApps;
  const [view, setView] = useState<CompareView>("machineApp");

  const screens: Record<CompareView, { lines: ScreenLine[]; caption: string }> = {
    machineApp: {
      lines: [
        { icon: Package, colour: "text-accent", text: copy.appSlotLeft },
        { icon: PackageX, colour: "text-red-700", text: copy.appSlotEmpty },
        { icon: BarChart3, colour: "text-muted", text: copy.appSales },
      ],
      caption: copy.appCaption,
    },
    vendraloop: {
      lines: [
        { icon: CalendarClock, colour: "text-primary", text: copy.planVisit },
        { icon: ShoppingBasket, colour: "text-primary", text: copy.planBring },
        { icon: Wallet, colour: "text-primary", text: copy.planCost },
        { icon: Wrench, colour: "text-accent", text: copy.planFix },
      ],
      caption: copy.planCaption,
    },
  };
  const options: { value: CompareView; label: string }[] = [
    { value: "machineApp", label: copy.machineApp },
    { value: "vendraloop", label: copy.vendraloop },
  ];
  const current = screens[view];
  const currentLabel = view === "machineApp" ? copy.machineApp : copy.vendraloop;
  const points = [copy.pointAnyMachine, copy.pointOnePlace, copy.pointAuditFile];

  return (
    <div className="grid min-w-0 gap-4 rounded-2xl border border-border bg-surface p-4 sm:p-5 md:grid-cols-[minmax(0,1fr)_minmax(15rem,0.9fr)] md:items-start">
      <div className="min-w-0 space-y-4">
        <div role="group" aria-label={copy.switchLabel} className="grid grid-cols-2 gap-1 rounded-lg border border-border bg-canvas p-1">
          {options.map((option) => (
            <button
              key={option.value}
              type="button"
              aria-pressed={view === option.value}
              className={cn(TOGGLE, view === option.value ? TOGGLE_ON : TOGGLE_OFF)}
              onClick={() => setView(option.value)}
            >
              {option.label}
            </button>
          ))}
        </div>
        <ul className="space-y-2">
          {points.map((point) => (
            <li key={point} className="flex min-w-0 items-start gap-2 text-sm leading-relaxed text-ink">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" aria-hidden="true" />
              <span className="min-w-0 break-words">{point}</span>
            </li>
          ))}
        </ul>
      </div>

      <div
        role="group"
        aria-label={formatText(t.guidePreview.sampleOf, { feature: currentLabel })}
        data-sample="true"
        className="min-w-0 space-y-2.5 rounded-xl border border-primary/20 bg-canvas p-3"
      >
        <p className="flex items-center gap-1.5 text-xs font-semibold text-primary">
          <span aria-hidden="true" className="size-1.5 rounded-full bg-primary" />
          {t.guidePreview.sample}
        </p>
        {/* The live region stays mounted; only its keyed child is replaced, so each switch is announced and animates once. */}
        <div aria-live="polite">
          <div key={view} className="panel-swap space-y-2">
            <ul className="space-y-1.5">
              {current.lines.map((line, index) => {
                const Icon = line.icon;
                return (
                  <li
                    key={line.text}
                    className="panel-swap-line flex min-w-0 items-start gap-2 rounded-lg border border-border bg-surface px-2.5 py-2 text-sm font-medium text-ink"
                    style={{ "--i": index } as CSSProperties}
                  >
                    <Icon className={cn("mt-0.5 h-4 w-4 shrink-0", line.colour)} aria-hidden="true" />
                    <span className="min-w-0 break-words">{line.text}</span>
                  </li>
                );
              })}
            </ul>
            <p className="text-xs leading-relaxed text-muted">{current.caption}</p>
          </div>
        </div>
      </div>
    </div>
  );
}
