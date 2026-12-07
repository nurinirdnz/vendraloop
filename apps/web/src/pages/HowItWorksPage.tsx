import { lazy, Suspense, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { ArrowDown, Info, Tag } from "lucide-react";
import { LoadingState } from "../components/LoadingState";
import { FeaturePreview, type GuideTool } from "../features/guide/FeaturePreview";
import { MachineAppCompare } from "../features/guide/MachineAppCompare";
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

/** Keeps each explanation, example and data section together under one heading. */
function Part({ id, title, tag, body, example, children }: {
  id: string;
  title: string;
  tag: string;
  body: string;
  example?: GuideTool;
  children?: ReactNode;
}) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="min-w-0 scroll-mt-24 space-y-4" data-reveal="">
      <div className={example ? "grid min-w-0 items-start gap-4 md:grid-cols-[minmax(0,1fr)_minmax(14rem,0.6fr)]" : undefined}>
        <div className="space-y-1.5">
          <SourceTag label={tag} />
          <h2 id={`${id}-title`} className="text-xl font-bold leading-tight tracking-tight text-ink">{title}</h2>
          <p className="max-w-prose text-sm leading-relaxed text-muted">{body}</p>
        </div>
        {example && <FeaturePreview tool={example} />}
      </div>
      {children}
    </section>
  );
}

/**
 * Public explainer for visit and refill recommendations. Examples and existing
 * charts keep their source labels and stay separate from owner data.
 */
export function HowItWorksPage() {
  const { t } = useLanguage();
  const copy = t.howItWorks;
  const topics = [
    ["how-machine-apps", copy.topicMachineApps],
    ["how-day-one", copy.topicStart],
    ["how-sold-out", copy.topicSoldOut],
    ["how-trips", copy.topicTrips],
    ["how-control", copy.topicControl],
    ["how-tested", copy.topicTested],
  ];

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

      <nav aria-label={copy.onThisPage} className="rounded-2xl border border-border bg-surface p-3 sm:p-4" data-reveal="">
        <p className="mb-2 text-sm font-bold text-ink">{copy.onThisPage}</p>
        <ul className="flex flex-wrap gap-2">
          {topics.map(([id, title]) => (
            <li key={id} className="min-w-0">
              <a href={`#${id}`} className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-border bg-canvas px-2.5 py-1 text-sm font-medium text-primary hover:border-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
                <ArrowDown className="size-4 shrink-0" aria-hidden="true" />
                {title}
              </a>
            </li>
          ))}
        </ul>
      </nav>

      <Part id="how-machine-apps" title={t.machineApps.title} tag={copy.tagHow} body={t.machineApps.body}>
        <MachineAppCompare />
      </Part>

      <Part id="how-day-one" title={copy.dayOneTitle} tag={copy.tagHow} body={copy.dayOneBody} example="visit" />

      <Part id="how-sold-out" title={copy.soldOutTitle} tag={copy.tagSample} body={copy.soldOutBody} example="stock">
        <Suspense fallback={<LoadingState message={t.insights.loadingForecast} />}>
          <ForecastComparisonChart />
        </Suspense>
      </Part>

      <Part id="how-trips" title={copy.tripTitle} tag={copy.tagSimulated} body={copy.tripBody} example="fleet">
        <BenchmarkScoreboard />
      </Part>

      <Part id="how-control" title={copy.controlTitle} tag={copy.tagHow} body={copy.controlBody} />

      <Part id="how-tested" title={copy.testedTitle} tag={copy.tagTested} body={copy.testedBody}>
        <ModelMonitoringPanel />
      </Part>
    </div>
  );
}
