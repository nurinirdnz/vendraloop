import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import {
  Box,
  CalendarClock,
  Candy,
  Coffee,
  Cookie,
  CupSoda,
  ChevronRight,
  CirclePlay,
  LogIn,
  Map as MapIcon,
  Milk,
  MessageCircle,
  Popcorn,
  ShoppingBasket,
  Smartphone,
  UserPlus,
  X,
  type LucideIcon,
} from "lucide-react";
import { AuroraBanner } from "../components/AuroraBanner";
import { AuthStatusCard } from "../features/auth/AuthStatusCard";
import { signInToDemo } from "../features/auth/demoAccount";
import { useAuth } from "../features/auth/useAuth";
import { DecisionPreviewPanel } from "../features/decision/DecisionPreviewPanel";
import { NextVisitCard } from "../features/decision/NextVisitCard";
import { useLanguage } from "../i18n/LanguageContext";
import { cn } from "../lib/cn";
import { getFrontendEnv } from "../lib/env";

const FOCUS_RING =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";

/**
 * Home, laid out like a mobile app:
 * - Signed in: live Next visit card first, then quick shortcuts and the account card.
 * - Guest: a vending-machine style welcome (aurora "glass" with Sign in /
 *   Create account / Try a demo, plus a keypad that explains the 3 steps).
 *   "Try a demo" signs in to the shared demo account (sample machines); without
 *   one set up, it shows the labelled sample estimate instead.
 * - Supabase not set up: the account card's setup note plus the sample estimate.
 * - Still checking sign-in: the account card only, so the demo never flashes.
 * Server connection details live on the Settings page, not here.
 */
export function HomePage() {
  const { t } = useLanguage();
  const { isConfigured, isLoading, user } = useAuth();
  const home = t.home;

  if (isConfigured && user) {
    return (
      <div className="space-y-5">
        <AuroraBanner title={home.signedInTitle} subtitle={home.subtitle} eyebrow={<Greeting />} />
        <div data-reveal="load">
          <NextVisitCard />
        </div>
        <section aria-labelledby="quick-actions" className="space-y-3" data-reveal="">
          <h2
            id="quick-actions"
            className="text-base font-bold leading-tight tracking-tight text-ink"
          >
            {home.quickTitle}
          </h2>
          <div className="grid gap-3 sm:grid-cols-3" data-reveal-group="">
            <QuickAction
              to="/machines"
              code="A1"
              icon={Box}
              title={home.quickStock}
              hint={home.quickStockHint}
            />
            <QuickAction
              to="/shopping"
              code="A2"
              icon={ShoppingBasket}
              title={home.quickShopping}
              hint={home.quickShoppingHint}
            />
            <QuickAction
              to="/fleet"
              code="A3"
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
        {!isConfigured && <DecisionPreviewPanel />}
      </div>
    );
  }

  return <GuestHome />;
}

/** Id of the sample estimate wrapper, linked from the "Try a demo" button. */
const DEMO_PANEL_ID = "home-sample-demo";

/** Shared look of the "Try a demo" button (both kinds). */
const DEMO_BUTTON_CLASS =
  "inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-full border border-primary/30 bg-primary-soft px-5 text-sm font-semibold text-primary transition-colors duration-150 hover:bg-white disabled:cursor-wait disabled:opacity-70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";

/**
 * Guest Home: the machine welcome with Sign in / Create account / Try a demo.
 * - Demo account set up (`VITE_DEMO_EMAIL` / `VITE_DEMO_PASSWORD`): "Try a demo"
 *   signs in to it, like opening a ready-made account with sample machines.
 * - Not set up (local preview): it shows the labelled sample estimate instead.
 */
function GuestHome() {
  if (getFrontendEnv().isDemoConfigured) {
    return <GuestMachineHero demoControl={<DemoAccountButton />} />;
  }
  return <GuestHomeWithSample />;
}

/**
 * "Try a demo" for the shared demo account: signs in, then Home switches to the
 * signed-in view by itself (useAuth hears the new session). Shows a busy label
 * while signing in and a plain message if it fails.
 */
function DemoAccountButton() {
  const { t } = useLanguage();
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [hasFailed, setHasFailed] = useState(false);

  const handleClick = async () => {
    setIsSigningIn(true);
    setHasFailed(false);
    const result = await signInToDemo();
    if (result !== "ok") {
      setHasFailed(true);
      setIsSigningIn(false);
    }
    // On success this component unmounts as Home swaps to the signed-in view.
  };

  return (
    <>
      <button
        type="button"
        onClick={() => void handleClick()}
        disabled={isSigningIn}
        aria-busy={isSigningIn}
        className={DEMO_BUTTON_CLASS}
      >
        <CirclePlay className="h-4 w-4" aria-hidden="true" />
        {isSigningIn ? t.home.demoOpening : t.home.demoButton}
      </button>
      {hasFailed && (
        <p role="alert" className="basis-full text-sm font-medium text-red-700">
          {t.home.demoError}
        </p>
      )}
    </>
  );
}

/**
 * Guest Home without a demo account: the sample restock estimate is shown only
 * after the visitor taps "Try a demo". Opening it scrolls the sample into view.
 */
function GuestHomeWithSample() {
  const { t } = useLanguage();
  const [isDemoOpen, setIsDemoOpen] = useState(false);
  const demoRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isDemoOpen) {
      return;
    }
    const reduceMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    demoRef.current?.scrollIntoView?.({ behavior: reduceMotion ? "auto" : "smooth", block: "start" });
  }, [isDemoOpen]);

  const toggle = (
    <button
      type="button"
      aria-expanded={isDemoOpen}
      aria-controls={DEMO_PANEL_ID}
      onClick={() => setIsDemoOpen((open) => !open)}
      className={DEMO_BUTTON_CLASS}
    >
      {isDemoOpen ? (
        <X className="h-4 w-4" aria-hidden="true" />
      ) : (
        <CirclePlay className="h-4 w-4" aria-hidden="true" />
      )}
      {isDemoOpen ? t.home.demoHide : t.home.demoButton}
    </button>
  );

  return (
    <div className="space-y-6">
      <GuestMachineHero demoControl={toggle} />
      {isDemoOpen && (
        <div id={DEMO_PANEL_ID} ref={demoRef} className="scroll-mt-24">
          <DecisionPreviewPanel />
        </div>
      )}
    </div>
  );
}

/** Selection codes printed on the keypad, one per "how it works" step. */
const STEP_CODES = ["A1", "A2", "A3"] as const;

/** A snack "packet": icon plus its food colour. Decoration only. */
interface Snack {
  icon: LucideIcon;
  colour: string;
}

/** Products standing on the shelf behind the machine glass. */
const SHELF_SNACKS: Snack[] = [
  { icon: CupSoda, colour: "text-primary" },
  { icon: Cookie, colour: "text-amber-600" },
  { icon: Coffee, colour: "text-amber-800" },
  { icon: Popcorn, colour: "text-red-600" },
  { icon: Candy, colour: "text-pink-600" },
  { icon: Milk, colour: "text-lime-700" },
];

/** The snack that drops into the tray when keypad key A1, A2 or A3 is pressed. */
const STEP_SNACKS: Snack[] = [SHELF_SNACKS[0], SHELF_SNACKS[1], SHELF_SNACKS[4]];

/**
 * Guest welcome drawn as the front of a vending machine:
 * - The lit "glass window" (aurora glow) holds the headline, the
 *   Sign in / Create account links and the "Try a demo" button.
 * - The side keypad teaches the 3 steps. Every step title is always visible on
 *   its key; pressing a key shows that step's details on the small display.
 * Phones stack window above keypad; from md up they sit side by side.
 */
function GuestMachineHero({
  demoControl,
}: {
  /** The "Try a demo" button, placed after Sign in / Create account. */
  demoControl: ReactNode;
}) {
  const { t } = useLanguage();
  const home = t.home;
  const [activeStep, setActiveStep] = useState(0);

  const steps: { icon: LucideIcon; title: string; body: string }[] = [
    { icon: Box, title: home.step1Title, body: home.step1Body },
    { icon: CalendarClock, title: home.step2Title, body: home.step2Body },
    { icon: MessageCircle, title: home.step3Title, body: home.step3Body },
  ];
  const current = steps[activeStep];
  const CurrentIcon = current.icon;
  const DroppedSnack = STEP_SNACKS[activeStep];
  const DroppedIcon = DroppedSnack.icon;

  return (
    <div className="machine-cabinet" data-reveal="load">
      <div className="grid gap-2.5 md:grid-cols-[minmax(0,1fr)_15rem]">
        <section className="aurora flex min-h-72 flex-col rounded-2xl p-5 pb-28 text-ink sm:min-h-96 sm:p-8 sm:pb-36">
          {/* Soft white wash behind the words keeps dark text easy to read over the glow. */}
          <div
            aria-hidden="true"
            className="absolute inset-0 -z-[1] bg-gradient-to-b from-white/85 from-10% via-white/45 via-45% to-transparent to-70%"
          />
          <p className="inline-flex w-fit items-center gap-1.5 rounded-full border border-white/80 bg-white/70 px-2.5 py-1 text-xs font-medium text-ink">
            <Smartphone className="h-3.5 w-3.5" aria-hidden="true" />
            {home.heroBadge}
          </p>
          <h1 className="mt-3 max-w-xl text-3xl font-extrabold leading-[1.1] tracking-tight sm:text-5xl">
            {home.title}
          </h1>
          <p className="mt-3 max-w-prose text-base leading-relaxed text-muted sm:text-lg">
            {home.subtitle}
          </p>
          <div className="mt-5 flex flex-wrap gap-3">
            <Link
              to="/login"
              className="inline-flex min-h-11 items-center gap-2 rounded-full bg-primary px-5 text-sm font-semibold text-white transition-colors duration-150 hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            >
              <LogIn className="h-4 w-4" aria-hidden="true" />
              {t.auth.signInTab}
            </Link>
            <Link
              to="/login?mode=signup"
              className="inline-flex min-h-11 items-center gap-2 rounded-full border border-border bg-white px-5 text-sm font-semibold text-ink transition-colors duration-150 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            >
              <UserPlus className="h-4 w-4" aria-hidden="true" />
              {t.auth.signUpTab}
            </Link>
            {demoControl}
          </div>

          {/* Products on a shelf behind the glass, each over its spiral coil. */}
          <div aria-hidden="true" className="absolute inset-x-4 bottom-4 sm:inset-x-8 sm:bottom-6">
            <ul className="flex items-end justify-between gap-2">
              {SHELF_SNACKS.map(({ icon: Icon, colour }, index) => (
                <li key={index} className="flex flex-col items-center gap-1">
                  <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-white/90 shadow-sm ring-1 ring-black/5 sm:h-11 sm:w-11">
                    <Icon className={cn("h-5 w-5 sm:h-6 sm:w-6", colour)} />
                  </span>
                  <span className="machine-coil w-8 sm:w-10" />
                </li>
              ))}
            </ul>
            <div className="mt-1 h-1 rounded-full bg-slate-400/50" />
          </div>
        </section>

        <section
          aria-labelledby="how-it-works"
          className="flex flex-col gap-3 rounded-2xl bg-white p-3 text-ink ring-1 ring-black/5"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 id="how-it-works" className="text-sm font-bold leading-tight tracking-tight">
              {home.stepsTitle}
            </h2>
            <span className="text-xs text-muted">{home.keypadHint}</span>
          </div>

          {/* The machine's small display: details of the key that is pressed. */}
          <div
            aria-live="polite"
            className="min-h-28 rounded-lg border border-primary/15 bg-lcd-screen p-3 shadow-[inset_0_1px_3px_rgb(74_21_56/0.08)]"
          >
            <p className="flex items-center gap-2 text-sm font-semibold text-lcd-ink">
              <CurrentIcon className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="font-mono">{STEP_CODES[activeStep]}</span>
              <span className="min-w-0">{current.title}</span>
            </p>
            <p className="mt-1.5 text-sm leading-relaxed text-lcd-ink/90">{current.body}</p>
          </div>

          <ol className="grid grid-cols-3 gap-2 md:grid-cols-1">
            {steps.map((step, index) => {
              const isActive = index === activeStep;
              return (
                <li key={step.title}>
                  <button
                    type="button"
                    aria-pressed={isActive}
                    onClick={() => setActiveStep(index)}
                    className={cn(
                      "flex h-full min-h-16 w-full cursor-pointer flex-col items-start gap-1 rounded-lg border px-2.5 py-2 text-left transition-colors duration-150 md:flex-row md:items-center md:gap-2.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
                      isActive
                        ? "border-primary/40 bg-primary-soft text-primary"
                        : "border-border bg-slate-50 text-ink hover:border-slate-300",
                    )}
                  >
                    <span
                      className={cn(
                        "rounded-sm px-1.5 py-0.5 font-mono text-xs font-bold",
                        isActive ? "bg-primary text-white" : "bg-slate-200 text-ink",
                      )}
                    >
                      {STEP_CODES[index]}
                    </span>
                    <span className="text-xs font-medium leading-snug">{step.title}</span>
                  </button>
                </li>
              );
            })}
          </ol>

          {/* Coin slot and note slot: decoration only. */}
          <div aria-hidden="true" className="mt-auto hidden items-center gap-3 md:flex">
            <span className="h-8 w-2 rounded-full bg-slate-200 shadow-[inset_0_1px_2px_rgb(11_11_31/0.2)]" />
            <span className="h-2 flex-1 rounded-full bg-slate-200 shadow-[inset_0_1px_2px_rgb(11_11_31/0.2)]" />
          </div>
        </section>
      </div>

      {/*
        Pick-up tray: pressing a keypad key drops that key's snack in here.
        `key` replays the drop each time. Decoration only (the display above
        already says what the key does).
      */}
      <div
        aria-hidden="true"
        className="mx-auto mt-2.5 flex h-12 w-2/3 items-end justify-center overflow-hidden rounded-xl bg-slate-200 pb-1 ring-1 ring-black/5 shadow-[inset_0_3px_8px_rgb(11_11_31/0.18)]"
      >
        <span
          key={activeStep}
          className="snack-drop flex h-9 w-9 items-center justify-center rounded-lg bg-white shadow-sm"
        >
          <DroppedIcon className={cn("h-5 w-5", DroppedSnack.colour)} />
        </span>
      </div>
    </div>
  );
}

/** Hour (0-23) when "morning" ends and "afternoon" begins. */
const AFTERNOON_FROM_HOUR = 12;
/** Hour (0-23) when "afternoon" ends and "evening" begins. */
const EVENING_FROM_HOUR = 19;

/**
 * Friendly greeting for the owner's local time of day plus today's date,
 * in the active language (e.g. "Good morning · Fri, 4 Dec").
 */
function Greeting() {
  const { language, t } = useLanguage();
  const now = new Date();
  const hour = now.getHours();
  const greeting =
    hour < AFTERNOON_FROM_HOUR
      ? t.home.greetingMorning
      : hour < EVENING_FROM_HOUR
        ? t.home.greetingAfternoon
        : t.home.greetingEvening;
  const date = new Intl.DateTimeFormat(language === "ms" ? "ms-MY" : "en-MY", {
    weekday: "short",
    day: "numeric",
    month: "short",
  }).format(now);
  return (
    <>
      {greeting} · {date}
    </>
  );
}

/** Page title and one-line subtitle used at the top of Home. */
function PageIntro({ title, subtitle }: { title: string; subtitle: string }) {
  return (
    <div data-reveal="load">
      <h1 className="text-2xl font-bold leading-tight tracking-tight text-ink sm:text-3xl">
        {title}
      </h1>
      <p className="mt-1.5 max-w-prose text-sm leading-relaxed text-muted sm:text-base">
        {subtitle}
      </p>
    </div>
  );
}

interface QuickActionProps {
  to: string;
  /** Vending-style selection code shown on the key, e.g. "A1". Decoration only. */
  code: string;
  icon: LucideIcon;
  title: string;
  hint: string;
}

/**
 * Large tappable shortcut tile (a real link) styled like a vending keypad key:
 * a selection code plate, icon, title and short hint.
 */
function QuickAction({ to, code, icon: Icon, title, hint }: QuickActionProps) {
  return (
    <Link
      to={to}
      className={`flex min-h-16 items-center gap-3 rounded-2xl border border-black/[0.06] bg-surface p-4 shadow-[0_1px_2px_rgb(11_11_31/0.04),0_12px_32px_-18px_rgb(11_11_31/0.18)] transition-colors duration-150 hover:bg-slate-50 ${FOCUS_RING}`}
    >
      <span className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-primary-soft text-primary">
        <Icon className="h-5 w-5" aria-hidden="true" />
        <span
          aria-hidden="true"
          className="absolute -right-1.5 -top-1.5 rounded-sm bg-ink px-1 font-mono text-[10px] font-bold leading-4 text-white"
        >
          {code}
        </span>
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold text-ink">{title}</span>
        <span className="block text-xs text-muted">{hint}</span>
      </span>
      <ChevronRight className="h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
    </Link>
  );
}
