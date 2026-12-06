import { Link } from "react-router-dom";
import {
  BarChart3,
  Box,
  CalendarClock,
  Info,
  LogIn,
  Map,
  ShoppingBasket,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import { useLanguage } from "../../i18n/LanguageContext";
import type { TranslationDictionary } from "../../i18n/en";
import { FeaturePreview, type GuideTool } from "./FeaturePreview";

type GuideCopy = TranslationDictionary["guide"];

/** The six tools, in the order an owner meets them. */
const TOOLS: { key: GuideTool; icon: LucideIcon }[] = [
  { key: "stock", icon: Box },
  { key: "visit", icon: CalendarClock },
  { key: "restock", icon: ShoppingBasket },
  { key: "problems", icon: Wrench },
  { key: "fleet", icon: Map },
  { key: "insights", icon: BarChart3 },
];

/** Title, one-line purpose and three steps for one tool, read from the dictionary. */
function toolCopy(copy: GuideCopy, key: GuideTool) {
  return {
    title: copy[`${key}Title`],
    body: copy[`${key}Body`],
    steps: [copy[`${key}Step1`], copy[`${key}Step2`], copy[`${key}Step3`]],
  };
}

const LINK_CLASS =
  "inline-flex min-h-11 items-center gap-1.5 rounded-md text-sm font-medium text-primary underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";

/**
 * Introduces the six tools with sample interactions, short instructions and
 * links to the demo and the explainer.
 */
export function FeatureGuide() {
  const { t } = useLanguage();
  const copy = t.guide;

  return (
    <section aria-labelledby="feature-guide-title" className="space-y-4" data-reveal="">
      <div>
        <h2 id="feature-guide-title" className="text-xl font-bold leading-tight tracking-tight text-ink">
          {copy.title}
        </h2>
        <p className="mt-1 max-w-prose text-sm leading-relaxed text-muted">{copy.subtitle}</p>
      </div>

      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" data-reveal-group="">
        {TOOLS.map(({ key, icon: Icon }) => {
          const tool = toolCopy(copy, key);
          return (
            <li key={key} className="grid min-w-0 content-start gap-3 rounded-2xl border border-border bg-surface p-4 sm:row-span-3 sm:grid-rows-subgrid" data-reveal="">
              <div className="space-y-2">
                <h3 className="flex items-center gap-2.5 text-base font-bold leading-tight tracking-tight text-ink">
                  <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-primary-soft text-primary">
                    <Icon className="size-5" aria-hidden="true" />
                  </span>
                  {tool.title}
                </h3>
                <p className="text-sm leading-relaxed text-muted">{tool.body}</p>
              </div>
              <FeaturePreview tool={key} />
              <div>
                <p className="text-xs font-semibold text-muted">{copy.stepsLabel}</p>
                <ol className="mt-1 list-decimal space-y-1 pl-5 text-sm leading-relaxed text-ink">
                  {tool.steps.map((step) => (
                    <li key={step}>{step}</li>
                  ))}
                </ol>
              </div>
            </li>
          );
        })}
      </ul>

      <div className="flex flex-wrap gap-x-5 gap-y-1">
        <Link to="/login" className={LINK_CLASS}>
          <LogIn className="h-4 w-4 shrink-0" aria-hidden="true" />
          {copy.tryDemo}
        </Link>
        <Link to="/how-it-works" className={LINK_CLASS}>
          <Info className="h-4 w-4 shrink-0" aria-hidden="true" />
          {copy.howLink}
        </Link>
      </div>
    </section>
  );
}
