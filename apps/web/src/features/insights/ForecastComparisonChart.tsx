import {
  CartesianGrid,
  Line,
  LineChart,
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

const SERIES = [
  { key: "actual_units", label: "observed", color: "var(--color-ink)", dash: "2 3" },
  { key: "naive_ma7", label: "naive", color: "var(--color-muted)", dash: "6 4" },
  { key: "vendraloop_p50", label: "forecastP50", color: "var(--color-primary)", dash: undefined },
  { key: "vendraloop_p90", label: "forecastP90", color: "var(--color-accent)", dash: "10 3 2 3" },
] as const;

/** Compares API-supplied daily sales and forecasts, highlighting early empty slots. */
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
            {SERIES.map((line) => (
              <li key={line.key} className="inline-flex items-center gap-1.5">
                <span aria-hidden="true" className="w-4 border-t-2" style={{
                  borderColor: line.color, borderTopStyle: line.dash ? "dashed" : "solid",
                }} />
                {copy[line.label]}
              </li>
            ))}
            {emptyDays.length > 0 && (
              <li className="inline-flex items-center gap-1.5">
                <span aria-hidden="true" className="size-2 rounded-full border-2 border-accent" />
                {copy.emptyEarlier}
              </li>
            )}
          </ul>
          <div className="h-72 min-w-0 sm:h-80">
            <ResponsiveContainer width="100%" height="100%" minWidth={0}>
              <LineChart data={series.points} margin={{ top: 8, right: 12, left: 0, bottom: 4 }}>
                <CartesianGrid stroke="var(--color-border)" vertical={false} />
                <XAxis dataKey="date" tickFormatter={format.day} tick={{ fontSize: 11 }} minTickGap={18} />
                <YAxis width={32} tick={{ fontSize: 11 }} />
                <Tooltip
                  labelFormatter={(value) => format.day(String(value))}
                  formatter={(value) => typeof value === "number" ? format.number(value) : String(value)}
                  contentStyle={{ borderRadius: 8, maxWidth: 225, whiteSpace: "normal" }}
                />
                {SERIES.map((line) => (
                  <Line
                    key={line.key}
                    type="linear"
                    dataKey={line.key}
                    name={copy[line.label]}
                    stroke={line.color}
                    strokeDasharray={line.dash}
                    strokeWidth={2}
                    dot={series.points.length === 1}
                    isAnimationActive={false}
                  />
                ))}
                {emptyDays.map((point) => (
                  <ReferenceDot key={point.date} x={point.date} y={point.actual_units} r={4}
                    stroke="var(--color-accent)" strokeWidth={2} fill="var(--color-surface)" />
                ))}
              </LineChart>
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
                        <dd className="font-medium tabular-nums">{format.number(point[line.key])}</dd>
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
