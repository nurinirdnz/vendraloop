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

type GuideCopy = TranslationDictionary["guide"];
type ToolKey = "stock" | "visit" | "restock" | "problems" | "fleet" | "insights";

/** The six tools, in the order an owner meets them. */
const TOOLS: { key: ToolKey; icon: LucideIcon }[] = [
  { key: "stock", icon: Box },
  { key: "visit", icon: CalendarClock },
  { key: "restock", icon: ShoppingBasket },
  { key: "problems", icon: Wrench },
  { key: "fleet", icon: Map },
  { key: "insights", icon: BarChart3 },
];

/** Title, one-line purpose and three steps for one tool, read from the dictionary. */
function toolCopy(copy: GuideCopy, key: ToolKey) {
  return {
    title: copy[`${key}Title`],
    body: copy[`${key}Body`],
    steps: [copy[`${key}Step1`], copy[`${key}Step2`], copy[`${key}Step3`]],
  };
}

const LINK_CLASS =
  "inline-flex min-h-11 items-center gap-1.5 rounded-md text-sm font-medium text-primary underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";

/**
 * Guest Home guide, under the machine welcome: what each of the six tools does
 * and three short steps to use it, then links to try the demo (on the Sign in
 * page) and to "How VendraLoop works" for how the estimates are made.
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

      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" data-reveal-group="">
        {TOOLS.map(({ key, icon: Icon }) => {
          const tool = toolCopy(copy, key);
          return (
            <li key={key} className="rounded-2xl border border-border bg-surface p-4" data-reveal="">
              <h3 className="flex items-center gap-2 text-base font-bold leading-tight tracking-tight text-ink">
                <Icon className="h-5 w-5 shrink-0 text-primary" aria-hidden="true" />
                {tool.title}
              </h3>
              <p className="mt-1.5 text-sm leading-relaxed text-muted">{tool.body}</p>
              <p className="mt-3 text-xs font-semibold text-muted">{copy.stepsLabel}</p>
              <ol className="mt-1 list-decimal space-y-1 pl-5 text-sm leading-relaxed text-ink">
                {tool.steps.map((step) => (
                  <li key={step}>{step}</li>
                ))}
              </ol>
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
