import { Link } from "react-router-dom";
import {
  Box,
  CalendarClock,
  ChevronRight,
  LogIn,
  Map as MapIcon,
  MessageCircle,
  ShoppingBasket,
  UserPlus,
  type LucideIcon,
} from "lucide-react";
import { Card } from "../components/Card";
import { AuthStatusCard } from "../features/auth/AuthStatusCard";
import { useAuth } from "../features/auth/useAuth";
import { DecisionPreviewPanel } from "../features/decision/DecisionPreviewPanel";
import { NextVisitCard } from "../features/decision/NextVisitCard";
import { useLanguage } from "../i18n/LanguageContext";

const FOCUS_RING =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";

/**
 * Home, laid out like a mobile app:
 * - Signed in: live Next visit card first, then quick shortcuts and the account card.
 * - Guest: a welcome banner with Sign in / Create account, 3 "how it works"
 *   steps, and the clearly labelled sample estimate.
 * - Supabase not set up: the account card's setup note plus the sample estimate.
 * Server connection details live on the Settings page, not here.
 */
export function HomePage() {
  const { t } = useLanguage();
  const { isConfigured, isLoading, user } = useAuth();
  const home = t.home;

  if (isConfigured && user) {
    return (
      <div className="space-y-5">
        <PageIntro title={home.signedInTitle} subtitle={home.subtitle} />
        <div data-reveal="load">
          <NextVisitCard />
        </div>
        <section aria-labelledby="quick-actions" className="space-y-3" data-reveal="">
          <h2 id="quick-actions" className="text-base font-bold leading-tight tracking-tight text-ink">
            {home.quickTitle}
          </h2>
          <div className="grid gap-3 sm:grid-cols-3" data-reveal-group="">
            <QuickAction to="/machines" icon={Box} title={home.quickStock} hint={home.quickStockHint} />
            <QuickAction
              to="/shopping"
              icon={ShoppingBasket}
              title={home.quickShopping}
              hint={home.quickShoppingHint}
            />
            <QuickAction
              to="/fleet"
              icon={MapIcon}
              title={home.quickFleet}
              hint={home.quickFleetHint}
            />
          </div>
        </section>
        <div data-reveal="">
          <AuthStatusCard />
        </div>
      </div>
    );
  }

  if (!isConfigured || isLoading) {
    return (
      <div className="space-y-5">
        <PageIntro title={home.title} subtitle={home.subtitle} />
        <AuthStatusCard />
        <DecisionPreviewPanel />
      </div>
    );
  }

  const steps: { icon: LucideIcon; title: string; body: string }[] = [
    { icon: Box, title: home.step1Title, body: home.step1Body },
    { icon: CalendarClock, title: home.step2Title, body: home.step2Body },
    { icon: MessageCircle, title: home.step3Title, body: home.step3Body },
  ];

  return (
    <div className="space-y-6">
      <section className="rounded-lg bg-primary p-5 text-white sm:p-8" data-reveal="load">
        <h1 className="max-w-xl text-2xl font-bold leading-tight tracking-tight sm:text-3xl">
          {home.title}
        </h1>
        <p className="mt-2 max-w-prose text-sm leading-relaxed text-white/90 sm:text-base">
          {home.subtitle}
        </p>
        <div className="mt-5 flex flex-wrap gap-3">
          <Link
            to="/login"
            className="inline-flex min-h-11 items-center gap-2 rounded-md bg-white px-4 text-sm font-semibold text-primary transition-colors duration-150 hover:bg-primary-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          >
            <LogIn className="h-4 w-4" aria-hidden="true" />
            {t.auth.signInTab}
          </Link>
          <Link
            to="/login?mode=signup"
            className="inline-flex min-h-11 items-center gap-2 rounded-md border border-white/60 px-4 text-sm font-semibold text-white transition-colors duration-150 hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          >
            <UserPlus className="h-4 w-4" aria-hidden="true" />
            {t.auth.signUpTab}
          </Link>
        </div>
      </section>

      <section aria-labelledby="how-it-works" className="space-y-3">
        <h2 id="how-it-works" className="text-base font-bold leading-tight tracking-tight text-ink">
          {home.stepsTitle}
        </h2>
        <ol className="grid gap-3 sm:grid-cols-3" data-reveal-group="">
          {steps.map((step, index) => {
            const Icon = step.icon;
            return (
              <li key={step.title} data-reveal="">
                <Card className="h-full">
                  <div className="flex items-center gap-3">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-primary-soft text-primary">
                      <Icon className="h-5 w-5" aria-hidden="true" />
                    </span>
                    <p className="text-xs font-semibold text-muted">{index + 1}</p>
                  </div>
                  <h3 className="mt-3 text-base font-bold leading-tight tracking-tight text-ink">
                    {step.title}
                  </h3>
                  <p className="mt-1 text-sm leading-relaxed text-muted">{step.body}</p>
                </Card>
              </li>
            );
          })}
        </ol>
      </section>

      <DecisionPreviewPanel />
    </div>
  );
}

/** Page title and one-line subtitle used at the top of Home. */
function PageIntro({ title, subtitle }: { title: string; subtitle: string }) {
  return (
    <div data-reveal="load">
      <h1 className="text-2xl font-bold leading-tight tracking-tight text-ink sm:text-3xl">{title}</h1>
      <p className="mt-1.5 max-w-prose text-sm leading-relaxed text-muted sm:text-base">{subtitle}</p>
    </div>
  );
}

interface QuickActionProps {
  to: string;
  icon: LucideIcon;
  title: string;
  hint: string;
}

/** Large tappable shortcut tile (a real link) with an icon, title and short hint. */
function QuickAction({ to, icon: Icon, title, hint }: QuickActionProps) {
  return (
    <Link
      to={to}
      className={`flex min-h-16 items-center gap-3 rounded-lg border border-border bg-surface p-4 shadow-[0_1px_2px_rgba(15,23,42,0.05)] transition-colors duration-150 hover:bg-slate-50 ${FOCUS_RING}`}
    >
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-primary-soft text-primary">
        <Icon className="h-5 w-5" aria-hidden="true" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold text-ink">{title}</span>
        <span className="block text-xs text-muted">{hint}</span>
      </span>
      <ChevronRight className="h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
    </Link>
  );
}
