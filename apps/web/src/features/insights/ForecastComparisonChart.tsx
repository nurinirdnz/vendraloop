import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceDot,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Card } from "../../components/Card";
import { ErrorBanner } from "../../components/ErrorBanner";
import { LoadingState } from "../../components/LoadingState";
import { useLanguage } from "../../i18n/LanguageContext";
import { makeMetricFormatters } from "./formatMetrics";
import { fetchDemoForecast } from "./insightsApi";
import { useInsightData } from "./useInsightData";

/** Every value per day, in the order the "See the daily numbers" table lists them. */
const SERIES = [
  { key: "actual_units", label: "observed" },
  { key: "naive_ma7", label: "naive" },
  { key: "vendraloop_p50", label: "forecastP50" },
  { key: "vendraloop_p90", label: "forecastP90" },
] as const;

/**
 * What the chart draws: actual sales as soft columns, the normal-day estimate
 * as a solid line and the busy-day estimate as a dashed line. The simple
 * 7-day average stays in the table only, so the chart is three marks, not
 * four crossing lines.
 */
const LEGEND = [
  { label: "observed", swatch: "size-3 rounded-sm bg-slate-300" },
  { label: "forecastP50", swatch: "w-4 border-t-2 border-primary" },
  { label: "forecastP90", swatch: "w-4 border-t-2 border-dashed border-accent" },
] as const;

/** Hover box order, same as the legend: actual sales, then normal day, then busy day. */
const TOOLTIP_ORDER = ["actual_units", "vendraloop_p50", "vendraloop_p90"] as const;

/**
 * Sample chart (simulated data from the API): daily items sold against the
 * normal-day and busy-day estimates, with a ring on days the item ran out
 * early. Shown inside "More details" and labelled as a sample.
 */
export function ForecastComparisonChart() {
  const { language, t } = useLanguage();
  const copy = t.insights;
  const forecast = useInsightData(fetchDemoForecast);
  const series = forecast.status === "ready" ? forecast.data : null;
  const format = makeMetricFormatters(language, copy.unavailable);
  const emptyDays = series?.points.filter((point) => point.empty_earlier_flag) ?? [];

  return (
    <Card className="min-w-0 space-y-4" data-sample={series?.is_sample ? "true" : undefined}>
      <div>
        <h2 className="text-lg font-bold tracking-tight">{copy.forecastTitle}</h2>
        <p className="mt-1 text-sm text-muted">{copy.forecastMachine}</p>
      </div>
      {forecast.status === "loading" && <LoadingState message={copy.loadingForecast} />}
      {forecast.status === "error" && (
        <ErrorBanner message={forecast.message} retryLabel={t.errors.retry} onRetry={forecast.retry} />
      )}
      {series?.is_sample && (
        <p className="rounded-md border border-accent/25 bg-accent-soft p-3 text-sm text-accent">
          {copy.sampleForecast}
        </p>
      )}
      {series && series.points.length === 0 && <p className="text-sm text-muted">{copy.noForecast}</p>}
      {series && series.points.length > 0 && (
        <>
          <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted" aria-label={copy.chartLegend}>
            {LEGEND.map((item) => (
              <li key={item.label} className="inline-flex items-center gap-1.5">
                <span aria-hidden="true" className={item.swatch} />
                {copy[item.label]}
              </li>
            ))}
            {emptyDays.length > 0 && (
              <li className="inline-flex items-center gap-1.5">
                <span aria-hidden="true" className="size-2.5 rounded-full border-2 border-accent bg-surface" />
                {copy.emptyEarlier}
              </li>
            )}
          </ul>
          <div className="h-64 min-w-0 sm:h-72">
            <ResponsiveContainer width="100%" height="100%" minWidth={0}>
              <ComposedChart data={series.points} margin={{ top: 12, right: 8, left: 0, bottom: 0 }} barCategoryGap="22%">
                <CartesianGrid stroke="var(--color-border)" vertical={false} />
                <XAxis
                  dataKey="date"
                  tickFormatter={format.day}
                  tick={{ fontSize: 11, fill: "var(--color-muted)" }}
                  tickLine={false}
                  axisLine={{ stroke: "var(--color-border)" }}
                  minTickGap={12}
                />
                <YAxis
                  width={32}
                  tick={{ fontSize: 11, fill: "var(--color-muted)" }}
                  tickLine={false}
                  axisLine={false}
                  allowDecimals={false}
                />
                <Tooltip
                  cursor={{ fill: "var(--color-primary-soft)" }}
                  labelFormatter={(value) => format.day(String(value))}
                  formatter={(value) => typeof value === "number" ? format.items(value) : String(value)}
                  itemSorter={(item) => TOOLTIP_ORDER.indexOf(String(item.dataKey) as (typeof TOOLTIP_ORDER)[number])}
                  itemStyle={{ color: "var(--color-ink)" }}
                  labelStyle={{ color: "var(--color-ink)", fontWeight: 600 }}
                  contentStyle={{
                    borderRadius: 8, border: "1px solid var(--color-border)", maxWidth: 225, whiteSpace: "normal",
                  }}
                />
                <Bar
                  dataKey="actual_units"
                  name={copy.observed}
                  fill="var(--color-slate-300)"
                  radius={[4, 4, 0, 0]}
                  maxBarSize={28}
                  isAnimationActive={false}
                />
                <Line
                  type="monotone"
                  dataKey="vendraloop_p50"
                  name={copy.forecastP50}
                  stroke="var(--color-primary)"
                  strokeWidth={2}
                  dot={series.points.length === 1}
                  isAnimationActive={false}
                />
                <Line
                  type="monotone"
                  dataKey="vendraloop_p90"
                  name={copy.forecastP90}
                  stroke="var(--color-accent)"
                  strokeWidth={2}
                  strokeDasharray="6 4"
                  dot={series.points.length === 1}
                  isAnimationActive={false}
                />
                {emptyDays.map((point) => (
                  <ReferenceDot key={point.date} x={point.date} y={point.actual_units} r={5}
                    stroke="var(--color-accent)" strokeWidth={2} fill="var(--color-surface)" />
                ))}
              </ComposedChart>
            </ResponsiveContainer>
          </div>
          <p className="text-xs text-muted">{copy.forecastUnits}</p>
          <details className="rounded-lg border border-border px-3 py-2 text-sm">
            <summary className="cursor-pointer font-medium text-primary focus-visible:outline-2 focus-visible:outline-primary">
              {copy.viewForecastData}
            </summary>
            <ul className="mt-2 divide-y divide-border">
              {series.points.map((point) => (
                <li key={point.date} className="py-2">
                  <time className="font-semibold" dateTime={point.date}>{format.day(point.date)}</time>
                  {point.empty_earlier_flag && <p className="text-xs font-medium text-accent">{copy.emptyEarlier}</p>}
                  <dl className="mt-1 grid grid-cols-2 gap-2 sm:grid-cols-4">
                    {SERIES.map((line) => (
                      <div key={line.key} className="min-w-0">
                        <dt className="break-words text-xs text-muted">{copy[line.label]}</dt>
                        <dd className="font-medium tabular-nums">{format.items(point[line.key])}</dd>
                      </div>
                    ))}
                  </dl>
                </li>
              ))}
            </ul>
          </details>
        </>
      )}
    </Card>
  );
}
