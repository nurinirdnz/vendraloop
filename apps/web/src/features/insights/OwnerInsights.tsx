import { lazy, Suspense, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, ArrowDownRight, ArrowUpRight, Minus, PackageX, ShoppingBasket, Wrench } from "lucide-react";
import { Card } from "../../components/Card";
import { EmptyState } from "../../components/EmptyState";
import { ErrorBanner } from "../../components/ErrorBanner";
import { LoadingState } from "../../components/LoadingState";
import { StatusBadge } from "../../components/StatusBadge";
import { useLanguage } from "../../i18n/LanguageContext";
import type { TranslationDictionary } from "../../i18n/en";
import { cn } from "../../lib/cn";
import { formatText } from "../../lib/format";
import type { OpenProblem } from "../fleet/ownerRoute";
import { loadOwnerInsights, TOP_COUNT, type OwnerAttention, type ProductSales } from "./ownerReport";
import { useInsightData } from "./useInsightData";

const DailySalesChart = lazy(() => import("./DailySalesChart").then((module) => ({ default: module.DailySalesChart })));

const LINK_BUTTON =
  "inline-flex min-h-11 items-center gap-1.5 rounded-md border border-border bg-surface px-3 py-2 text-sm font-semibold text-primary transition-colors duration-150 hover:bg-primary-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";

/** Number and money formats for the current language; missing money shows "Not available". */
function useFormats() {
  const { language, t } = useLanguage();
  const locale = language === "ms" ? "ms-MY" : "en-MY";
  const money = new Intl.NumberFormat(locale, { style: "currency", currency: "MYR" });
  const whole = new Intl.NumberFormat(locale, { maximumFractionDigits: 0 });
  const percent = new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 0 });
  const day = new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", timeZone: "UTC" });
  return {
    money: (value: number) => money.format(value),
    moneyOrMissing: (value: number | null) => (value === null ? t.insights.unavailable : money.format(value)),
    whole: (value: number) => whole.format(value),
    percent: (value: number) => percent.format(value),
    day: (date: string) => day.format(new Date(`${date}T00:00:00Z`)),
  };
}

/** One headline number with its label and a short line under it. */
function StatTile({ label, value, detail, tone }: { label: string; value: string; detail?: ReactNode; tone?: "warning" }) {
  return (
    <div className={cn("min-w-0 rounded-xl border p-3 sm:p-4", tone === "warning" ? "border-accent/25 bg-accent-soft" : "border-border bg-canvas")}>
      <p className="text-xs font-medium text-muted">{label}</p>
      <p className="mt-1 wrap-anywhere text-xl font-extrabold leading-tight tracking-tight tabular-nums text-ink sm:text-2xl">{value}</p>
      {detail && <div className="mt-1 text-xs leading-snug text-muted">{detail}</div>}
    </div>
  );
}

/** "8% more than the week before", with an arrow; never colour alone. */
function WeekChange({ change }: { change: number | null }) {
  const { t } = useLanguage();
  const format = useFormats();
  const copy = t.ownerReport;
  if (change === null) return <span>{copy.changeNone}</span>;
  const rounded = Math.round(change * 100);
  if (rounded === 0) {
    return (
      <span className="inline-flex items-center gap-1">
        <Minus className="h-3.5 w-3.5" aria-hidden="true" />
        {copy.changeSame}
      </span>
    );
  }
  const up = rounded > 0;
  const Icon = up ? ArrowUpRight : ArrowDownRight;
  return (
    <span className={cn("inline-flex items-center gap-1 font-medium", up ? "text-success" : "text-accent")}>
      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
      {formatText(up ? copy.changeUp : copy.changeDown, { pct: format.percent(Math.abs(change)) })}
    </span>
  );
}

/**
 * Ranked list: name, a bar sized against the largest value, and the figure.
 * `scaleMax` keeps a continued list on the same scale as the first part.
 */
function RankedBars({
  rows,
  label,
  scaleMax,
}: {
  rows: { key: string; name: string; value: number; figure: string }[];
  label: string;
  scaleMax?: number;
}) {
  const max = scaleMax ?? Math.max(...rows.map((row) => row.value), 0);
  return (
    <ol className="space-y-2.5" aria-label={label}>
      {rows.map((row) => (
        <li key={row.key} className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1">
          <span className="wrap-anywhere text-sm text-ink">{row.name}</span>
          <span className="text-sm font-semibold tabular-nums text-ink">{row.figure}</span>
          <span className="col-span-2 h-2 overflow-hidden rounded-full bg-slate-100" aria-hidden="true">
            <span
              className="block h-full rounded-full bg-primary"
              style={{ width: `${max > 0 ? Math.max((row.value / max) * 100, row.value > 0 ? 3 : 0) : 0}%` }}
            />
          </span>
        </li>
      ))}
    </ol>
  );
}

/** Plain name of one open problem, in the current language. */
function problemLabel(problem: OpenProblem, t: TranslationDictionary): string {
  if (problem.kind === "issue" && problem.issueType) return t.issues[problem.issueType];
  if (problem.kind === "report" && problem.reportCategory) return t.customerReport[problem.reportCategory];
  return t.issues.other;
}

function productRows(products: ProductSales[], t: TranslationDictionary) {
  return products.map((product) => ({
    key: product.productName,
    name: product.productName,
    value: product.items,
    figure: formatText(t.ownerReport.itemsSold, { items: product.items }),
  }));
}

/** "Needs your attention": repairs first, then sold-out items, then items that ran out early. */
function NeedsAttention({ report }: { report: OwnerAttention }) {
  const { t } = useLanguage();
  const copy = t.ownerReport;
  const hasRepairs = report.needsRepair.length > 0;
  const hasSoldOut = report.soldOutNow.items > 0;
  const hasRanOut = report.ranOutEarly > 0;

  return (
    <Card className="min-w-0 space-y-3" data-reveal="">
      <h2 className="flex items-center gap-2 text-lg font-bold leading-tight tracking-tight text-ink">
        <AlertTriangle className="h-5 w-5 text-accent" aria-hidden="true" />
        {copy.attentionTitle}
      </h2>
      {!hasRepairs && !hasSoldOut && !hasRanOut ? (
        <p className="text-sm text-muted">{copy.attentionNone}</p>
      ) : (
        <ul className="divide-y divide-border border-y border-border">
          {report.needsRepair.slice(0, TOP_COUNT).map((machine) => (
            <li key={machine.machineId} className="flex min-w-0 flex-wrap items-start gap-2 py-3">
              <Wrench className="mt-0.5 h-4 w-4 shrink-0 text-accent" aria-hidden="true" />
              <p className="min-w-0 flex-1 wrap-anywhere text-sm text-ink">
                <span className="font-semibold">{machine.name} · {machine.machineCode}</span>
                {": "}
                {[...new Set(machine.problems.map((problem) => problemLabel(problem, t)))].join(", ")}
              </p>
              {machine.urgent && <StatusBadge tone="warning" label={copy.urgent} />}
            </li>
          ))}
          {hasSoldOut && (
            <li className="flex min-w-0 items-start gap-2 py-3">
              <PackageX className="mt-0.5 h-4 w-4 shrink-0 text-red-700" aria-hidden="true" />
              <p className="min-w-0 break-words text-sm text-ink">
                {formatText(copy.soldOutLine, { items: report.soldOutNow.items, machines: report.soldOutNow.machines })}
              </p>
            </li>
          )}
          {hasRanOut && (
            <li className="flex min-w-0 items-start gap-2 py-3">
              <ShoppingBasket className="mt-0.5 h-4 w-4 shrink-0 text-accent" aria-hidden="true" />
              <p className="min-w-0 break-words text-sm text-ink">{formatText(copy.ranOutLine, { count: report.ranOutEarly })}</p>
            </li>
          )}
        </ul>
      )}
      <div className="flex flex-wrap gap-2">
        {hasRepairs && <Link to="/machines" className={LINK_BUTTON}>{copy.openMachines}</Link>}
        {(hasSoldOut || hasRanOut) && <Link to="/shopping" className={LINK_BUTTON}>{copy.openRestock}</Link>}
      </div>
    </Card>
  );
}

/**
 * The owner's own report, built from their saved sales, stock and problems
 * (the demo account sees its sample the same way): headline numbers for the
 * last 7 full days (up to yesterday), daily sales for 14 days, best and slow sellers, sales per
 * machine, and what needs attention. Every number is real saved data or a
 * clearly named estimate; missing numbers say "Not available".
 *
 * `footer` (such as a link to more detail) is shown only once loading has
 * finished, after the report, so it never fades in under the loading
 * placeholder and then jumps down when the report arrives.
 */
export function OwnerInsights({ footer }: { footer?: ReactNode }) {
  const { t } = useLanguage();
  const copy = t.ownerReport;
  const format = useFormats();
  const result = useInsightData(loadOwnerInsights);

  if (result.status === "loading") return <LoadingState message={copy.loading} />;
  if (result.status === "error") {
    return (
      <div className="min-w-0 space-y-5">
        <ErrorBanner message={copy.error} retryLabel={t.errors.retry} onRetry={result.retry} />
        {footer}
      </div>
    );
  }
  if (result.data.status === "salesUnavailable") {
    return (
      <div className="min-w-0 space-y-5" data-reveal-group="">
        <NeedsAttention report={result.data.report} />
        <ErrorBanner message={copy.error} retryLabel={t.errors.retry} onRetry={result.retry} />
        {footer}
      </div>
    );
  }
  const { report } = result.data;

  if (!report.hasSales) {
    return (
      <div className="min-w-0 space-y-5" data-reveal-group="">
        <div data-reveal="">
          <EmptyState
            icon={ShoppingBasket}
            title={copy.emptyTitle}
            description={copy.emptyBody}
            actionLabel={copy.emptyAction}
            actionTo="/machines"
          />
        </div>
        <NeedsAttention report={report} />
        {footer}
      </div>
    );
  }

  const machineRows = report.byMachine.map((machine) => ({
    key: machine.machineId,
    name: `${machine.name} · ${machine.machineCode}`,
    value: machine.revenueRm,
    figure: format.money(machine.revenueRm),
  }));

  return (
    <div className="min-w-0 space-y-5" data-reveal-group="">
      <Card className="min-w-0" data-reveal="">
        <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
          <StatTile
            label={copy.salesWeek}
            value={format.money(report.thisWeek.revenueRm)}
            detail={<WeekChange change={report.changeVsLastWeek} />}
          />
          <StatTile label={copy.profitWeek} value={format.moneyOrMissing(report.thisWeekProfitRm)} detail={copy.profitHint} />
          <StatTile label={copy.itemsWeek} value={format.whole(report.thisWeek.items)} />
          <StatTile
            label={copy.soldOutNow}
            value={format.whole(report.soldOutNow.items)}
            detail={formatText(copy.soldOutDetail, { machines: report.soldOutNow.machines })}
            tone={report.soldOutNow.items > 0 ? "warning" : undefined}
          />
        </div>
        <p className="mt-3 max-w-prose text-xs leading-relaxed text-muted">{copy.weekHint}</p>
      </Card>

      <NeedsAttention report={report} />

      <Card className="min-w-0 space-y-2" data-reveal="">
        <h2 className="text-lg font-bold leading-tight tracking-tight text-ink">{copy.chartTitle}</h2>
        <Suspense fallback={<LoadingState message={copy.loading} />}>
          <DailySalesChart
            days={report.days}
            dailyAverageRm={report.dailyAverageRm}
            formatMoney={format.money}
            formatDay={format.day}
          />
        </Suspense>
        <p className="max-w-prose text-xs leading-relaxed text-muted">{copy.chartHint}</p>
        <details className="rounded-lg border border-border px-3 py-2 text-sm">
          <summary className="cursor-pointer font-medium text-primary focus-visible:outline-2 focus-visible:outline-primary">
            {copy.seeDaily}
          </summary>
          <table className="mt-2 w-full table-fixed wrap-anywhere text-left text-sm">
            <thead className="text-xs text-muted">
              <tr>
                <th scope="col" className="py-1 font-medium">{copy.dayColumn}</th>
                <th scope="col" className="py-1 text-right font-medium">{copy.salesColumn}</th>
                <th scope="col" className="py-1 text-right font-medium">{copy.itemsColumn}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {report.days.map((day) => (
                <tr key={day.date}>
                  <th scope="row" className="py-1.5 font-medium text-ink">{format.day(day.date)}</th>
                  <td className="py-1.5 text-right tabular-nums">{day.items > 0 ? format.money(day.revenueRm) : copy.tooltipNone}</td>
                  <td className="py-1.5 text-right tabular-nums">{day.items > 0 ? format.whole(day.items) : "–"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      </Card>

      <div className={cn("grid min-w-0 gap-5", report.slowSellers && "lg:grid-cols-2")} data-reveal="">
        <Card className="min-w-0 space-y-3">
          <div>
            <h2 className="text-lg font-bold leading-tight tracking-tight text-ink">{copy.bestTitle}</h2>
            <p className="mt-1 text-sm text-muted">{copy.bestHint}</p>
          </div>
          <RankedBars rows={productRows(report.bestSellers, t)} label={copy.bestTitle} />
        </Card>
        {report.slowSellers && (
          <Card className="min-w-0 space-y-3">
            <div>
              <h2 className="text-lg font-bold leading-tight tracking-tight text-ink">{copy.slowTitle}</h2>
              <p className="mt-1 text-sm text-muted">{copy.slowHint}</p>
            </div>
            <RankedBars rows={productRows(report.slowSellers, t)} label={copy.slowTitle} />
          </Card>
        )}
      </div>

      {machineRows.length > 1 && (
        <Card className="min-w-0 space-y-3" data-reveal="">
          <div>
            <h2 className="text-lg font-bold leading-tight tracking-tight text-ink">{copy.machinesTitle}</h2>
            <p className="mt-1 max-w-prose text-sm text-muted">{copy.machinesHint}</p>
          </div>
          <RankedBars rows={machineRows.slice(0, TOP_COUNT)} label={copy.machinesTitle} />
          {machineRows.length > TOP_COUNT && (
            <details className="text-sm">
              <summary className="cursor-pointer font-medium text-primary focus-visible:outline-2 focus-visible:outline-primary">
                {formatText(copy.seeAllMachines, { count: machineRows.length })}
              </summary>
              <div className="mt-3">
                <RankedBars
                  rows={machineRows.slice(TOP_COUNT)}
                  label={copy.machinesTitle}
                  scaleMax={machineRows[0]?.value}
                />
              </div>
            </details>
          )}
        </Card>
      )}
      {footer}
    </div>
  );
}
