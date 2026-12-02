import type { LanguageCode } from "../../i18n/LanguageContext";

/** Formats supplied metrics consistently and leaves missing readings visibly unavailable. */
export function makeMetricFormatters(language: LanguageCode, unavailable: string) {
  const locale = language === "ms" ? "ms-MY" : "en-MY";
  const decimal = new Intl.NumberFormat(locale, { maximumFractionDigits: 3 });
  const percent = new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 1 });
  const ringgit = new Intl.NumberFormat(locale, { style: "currency", currency: "MYR" });
  const calendar = new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", timeZone: "UTC" });

  const format = (value: number | null | undefined, formatter: Intl.NumberFormat) =>
    typeof value === "number" && Number.isFinite(value) ? formatter.format(value) : unavailable;

  return {
    number: (value: number | null | undefined) => format(value, decimal),
    ratio: (value: number | null | undefined) => format(value, percent),
    money: (value: number | null | undefined) => format(value, ringgit),
    day: (value: string) => {
      const day = new Date(`${value}T00:00:00Z`);
      return Number.isNaN(day.getTime()) ? value : calendar.format(day);
    },
  };
}
