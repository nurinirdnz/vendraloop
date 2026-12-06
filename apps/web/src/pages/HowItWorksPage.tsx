import { lazy, Suspense, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { Info, Tag } from "lucide-react";
import { LoadingState } from "../components/LoadingState";
import { BenchmarkScoreboard } from "../features/insights/BenchmarkScoreboard";
import { ModelMonitoringPanel } from "../features/insights/ModelMonitoringPanel";
import { useLanguage } from "../i18n/LanguageContext";

const ForecastComparisonChart = lazy(() => import("../features/insights/ForecastComparisonChart").then(
  (module) => ({ default: module.ForecastComparisonChart }),
));

/** Small label saying where a section's data comes from, so it is never mistaken for the owner's own. */
function SourceTag({ label }: { label: string }) {
  return (
    <span className="inline-flex w-fit items-center gap-1 rounded-full border border-border bg-surface px-2.5 py-0.5 text-xs font-medium text-muted">
      <Tag className="h-3 w-3" aria-hidden="true" />
      {label}
    </span>
  );
}

/** One part of the page: title, data tag, a short plain explanation, then any chart or table. */
function Part({ id, title, tag, body, children }: {
  id: string;
  title: string;
  tag: string;
  body: string;
  children?: ReactNode;
}) {
  return (
    <section aria-labelledby={id} className="space-y-3" data-reveal="">
      <div className="space-y-1.5">
        <SourceTag label={tag} />
        <h2 id={id} className="text-xl font-bold leading-tight tracking-tight text-ink">{title}</h2>
        <p className="max-w-prose text-sm leading-relaxed text-muted">{body}</p>
      </div>
      {children}
    </section>
  );
}

/**
 * "How VendraLoop works": public page (no sign-in) that explains how the app
 * decides when to visit and what to bring, following the four problems in the
 * README: starting from day one, items that sold out early, one trip for
 * refills and repairs, and owner control. It holds everything that is NOT the
 * owner's own data, each part tagged with its source: the sample sales chart
 * (sample data), the trip comparison (simulated test) and the accuracy check
 * on public sales data plus whole-system usage (public test data). Insights,
 * Next visit, Settings and the guest Home link here.
 */
export function HowItWorksPage() {
  const { t } = useLanguage();
  const copy = t.howItWorks;

  return (
    <div className="min-w-0 space-y-8">
      <div data-reveal="load" className="space-y-3">
        <h1 className="text-2xl font-bold leading-tight tracking-tight text-ink">{copy.title}</h1>
        <p className="max-w-prose text-sm leading-relaxed text-muted">{copy.subtitle}</p>
        <p className="flex max-w-prose items-start gap-2 rounded-lg border border-border bg-surface p-3 text-sm leading-relaxed text-ink">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
          <span>
            {copy.notYours}{" "}
            <Link to="/" className="font-medium text-primary underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
              {t.nav.home}
            </Link>
            {" · "}
            <Link to="/insights" className="font-medium text-primary underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
              {t.nav.insights}
            </Link>
          </span>
        </p>
      </div>

      <Part id="how-day-one" title={copy.dayOneTitle} tag={copy.tagHow} body={copy.dayOneBody} />

      <Part id="how-sold-out" title={copy.soldOutTitle} tag={copy.tagSample} body={copy.soldOutBody}>
        <Suspense fallback={<LoadingState message={t.insights.loadingForecast} />}>
          <ForecastComparisonChart />
        </Suspense>
      </Part>

      <Part id="how-trips" title={copy.tripTitle} tag={copy.tagSimulated} body={copy.tripBody}>
        <BenchmarkScoreboard />
      </Part>

      <Part id="how-control" title={copy.controlTitle} tag={copy.tagHow} body={copy.controlBody} />

      <Part id="how-tested" title={copy.testedTitle} tag={copy.tagTested} body={copy.testedBody}>
        <ModelMonitoringPanel />
      </Part>
    </div>
  );
}
