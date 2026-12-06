import { Bar, BarChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useLanguage } from "../../i18n/LanguageContext";
import { formatText } from "../../lib/format";
import type { DaySales } from "./ownerReport";

interface DailySalesChartProps {
  days: DaySales[];
  dailyAverageRm: number;
  formatMoney: (value: number) => string;
  formatDay: (date: string) => string;
}

interface ChartPoint {
  date: string;
  /** Null on a day with no sales saved, so no bar is drawn (not a bar of zero). */
  revenueRm: number | null;
  items: number;
}

/** Hover box: the day, its sales in RM and items, in text colours. */
function SalesTooltip({
  active,
  payload,
  formatMoney,
  formatDay,
}: {
  active?: boolean;
  payload?: readonly { payload?: ChartPoint }[];
  formatMoney: (value: number) => string;
  formatDay: (date: string) => string;
}) {
  const { t } = useLanguage();
  const point = payload?.[0]?.payload;
  if (!active || !point) return null;
  return (
    <div className="rounded-lg border border-border bg-surface px-3 py-2 text-sm shadow-[0_8px_24px_-12px_rgb(11_11_31/0.3)]">
      <p className="font-semibold text-ink">{formatDay(point.date)}</p>
      {point.revenueRm === null ? (
        <p className="text-muted">{t.ownerReport.tooltipNone}</p>
      ) : (
        <>
          <p className="tabular-nums text-ink">{formatMoney(point.revenueRm)}</p>
          <p className="tabular-nums text-muted">{formatText(t.ownerReport.tooltipItems, { items: point.items })}</p>
        </>
      )}
    </div>
  );
}

/**
 * Daily sales (RM) for the report period as thin columns in one colour, with
 * a soft line at the daily average. Days with no sales saved show no column.
 */
export function DailySalesChart({ days, dailyAverageRm, formatMoney, formatDay }: DailySalesChartProps) {
  const { t } = useLanguage();
  const points: ChartPoint[] = days.map((day) => ({
    date: day.date,
    revenueRm: day.items > 0 ? day.revenueRm : null,
    items: day.items,
  }));
  const wholeRm = (value: number) => formatMoney(value).replace(/\.00$/, "");

  return (
    <div className="h-64 min-w-0 sm:h-72">
      <ResponsiveContainer width="100%" height="100%" minWidth={0}>
        <BarChart data={points} margin={{ top: 20, right: 8, left: 4, bottom: 0 }} barCategoryGap="22%">
          <CartesianGrid stroke="var(--color-border)" vertical={false} />
          <XAxis
            dataKey="date"
            tickFormatter={formatDay}
            tick={{ fontSize: 11, fill: "var(--color-muted)" }}
            tickLine={false}
            axisLine={{ stroke: "var(--color-border)" }}
            minTickGap={12}
          />
          <YAxis
            width={56}
            tickFormatter={wholeRm}
            tick={{ fontSize: 11, fill: "var(--color-muted)" }}
            tickLine={false}
            axisLine={false}
            allowDecimals={false}
          />
          <Tooltip
            cursor={{ fill: "var(--color-primary-soft)" }}
            content={({ active, payload }) => (
              <SalesTooltip
                active={active}
                payload={payload as readonly { payload?: ChartPoint }[] | undefined}
                formatMoney={formatMoney}
                formatDay={formatDay}
              />
            )}
          />
          {dailyAverageRm > 0 && (
            <ReferenceLine
              y={dailyAverageRm}
              stroke="var(--color-muted)"
              strokeDasharray="4 4"
              label={{
                value: formatText(t.ownerReport.average, { amount: wholeRm(dailyAverageRm) }),
                position: "insideTopLeft",
                fill: "var(--color-muted)",
                fontSize: 11,
                dy: -16,
              }}
            />
          )}
          <Bar dataKey="revenueRm" fill="var(--color-primary)" radius={[4, 4, 0, 0]} maxBarSize={28} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
