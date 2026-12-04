import { useEffect } from "react";
import { Link, NavLink, Outlet, useLocation } from "react-router-dom";
import {
  BarChart3,
  Box,
  Home,
  Languages,
  LogIn,
  Map,
  Settings,
  ShoppingBasket,
} from "lucide-react";
import { useAuth } from "../features/auth/useAuth";
import { useLanguage } from "../i18n/LanguageContext";
import { cn } from "../lib/cn";
import { useRevealOnRoute } from "../lib/useReveal";

const FOCUS_RING =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";

/**
 * Responsive app shell, mobile first:
 * - Phones: compact header (logo, Sign in, language, Settings gear) and a
 *   5-tab bottom bar with a pill on the active tab, padded for the phone's home bar.
 * - Desktop (lg+): header plus a side menu with all 6 pages, and a footer.
 */
export function AppLayout() {
  const { language, setLanguage, t } = useLanguage();
  const location = useLocation();
  const { isConfigured, isLoading: isAuthLoading, user } = useAuth();
  useRevealOnRoute(location.pathname);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "instant" });
  }, [location.pathname]);

  const tabs = [
    { to: "/", label: t.nav.home, icon: Home, end: true },
    { to: "/machines", label: t.nav.machines, icon: Box, end: false },
    { to: "/shopping", label: t.nav.shopping, icon: ShoppingBasket, end: false },
    { to: "/fleet", label: t.nav.fleet, icon: Map, end: false },
    { to: "/insights", label: t.nav.insights, icon: BarChart3, end: false },
  ];
  const settingsItem = { to: "/settings", label: t.nav.settings, icon: Settings, end: false };
  const sideItems = [...tabs, settingsItem];

  // Guests get a "Sign in" button in the header (except on the sign-in page itself).
  const showSignIn = isConfigured && !isAuthLoading && !user && location.pathname !== "/login";

  const nextLanguage = language === "en" ? "ms" : "en";
  const switchLabel = language === "en" ? t.language.switchToMs : t.language.switchToEn;

  return (
    <div className="min-h-screen bg-canvas text-ink">
      <header className="sticky top-0 z-20 border-b border-border bg-surface">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-2.5 sm:px-6">
          <Link to="/" className={cn("flex min-w-0 items-center gap-2.5 rounded-md", FOCUS_RING)}>
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-primary">
              <Box className="h-5 w-5 text-white" aria-hidden="true" />
            </span>
            <span className="min-w-0">
              <span className="block truncate font-display text-base font-bold leading-tight tracking-tight text-ink">
                {t.appName}
              </span>
              <span className="hidden text-xs text-muted sm:block">{t.appSubtitle}</span>
            </span>
          </Link>

          <div className="flex shrink-0 items-center gap-2">
            {showSignIn && (
              <Link
                to="/login"
                className={cn(
                  "inline-flex min-h-10 min-w-10 items-center justify-center gap-1.5 whitespace-nowrap rounded-md bg-primary px-2.5 text-sm font-medium text-white transition-colors duration-150 hover:bg-primary-hover sm:px-3",
                  FOCUS_RING,
                )}
              >
                <LogIn className="h-4 w-4" aria-hidden="true" />
                {/* Icon-only on phones (the name is still read out); text from sm up. */}
                <span className="sr-only sm:not-sr-only">{t.nav.signIn}</span>
              </Link>
            )}
            <button
              type="button"
              onClick={() => setLanguage(nextLanguage)}
              aria-label={switchLabel}
              className={cn(
                "inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-md border border-border bg-surface px-3 text-sm font-medium text-ink transition-colors duration-150 hover:bg-slate-50",
                FOCUS_RING,
              )}
            >
              <Languages className="h-4 w-4 text-primary" aria-hidden="true" />
              <span className="hidden sm:inline">{switchLabel}</span>
              <span className="sm:hidden" aria-hidden="true">
                {nextLanguage === "ms" ? "BM" : "EN"}
              </span>
            </button>
            {/* On phones Settings lives here, so the bottom bar keeps 5 tabs. */}
            <NavLink
              to="/settings"
              aria-label={t.nav.settings}
              className={({ isActive }) =>
                cn(
                  "inline-flex h-10 w-10 items-center justify-center rounded-md border transition-colors duration-150 lg:hidden",
                  isActive
                    ? "border-primary/30 bg-primary-soft text-primary"
                    : "border-border bg-surface text-ink hover:bg-slate-50",
                  FOCUS_RING,
                )
              }
            >
              <Settings className="h-4 w-4" aria-hidden="true" />
            </NavLink>
          </div>
        </div>
      </header>

      <div className="mx-auto flex max-w-6xl gap-8 px-4 pb-28 pt-5 sm:px-6 sm:pt-6 lg:pb-12">
        <nav aria-label={t.nav.primaryLabel} className="hidden w-56 shrink-0 lg:block">
          <ul className="sticky top-24 space-y-1">
            {sideItems.map((item) => {
              const Icon = item.icon;
              return (
                <li key={item.to}>
                  <NavLink
                    to={item.to}
                    end={item.end}
                    className={({ isActive }) =>
                      cn(
                        "flex items-center gap-3 rounded-md px-3 py-2.5 text-sm font-medium transition-colors duration-150",
                        isActive
                          ? "bg-primary-soft text-primary"
                          : "text-muted hover:bg-slate-100 hover:text-ink",
                        FOCUS_RING,
                      )
                    }
                  >
                    <Icon className="h-5 w-5 shrink-0" aria-hidden="true" />
                    <span>{item.label}</span>
                  </NavLink>
                </li>
              );
            })}
          </ul>
        </nav>

        <main className="min-w-0 flex-1">
          <Outlet />
        </main>
      </div>

      <footer className="hidden border-t border-border bg-surface lg:block">
        <div className="mx-auto max-w-6xl px-6 py-4 text-xs text-muted">{t.footer.note}</div>
      </footer>

      <nav
        aria-label={t.nav.mobileLabel}
        className="fixed inset-x-0 bottom-0 z-20 border-t border-border bg-surface pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] lg:hidden"
      >
        <ul className="mx-auto grid max-w-lg grid-cols-5">
          {tabs.map((item) => {
            const Icon = item.icon;
            return (
              <li key={item.to}>
                <NavLink
                  to={item.to}
                  end={item.end}
                  className={({ isActive }) =>
                    cn(
                      "group flex min-h-16 flex-col items-center justify-center gap-1 px-1 text-[11px] font-medium transition-colors duration-150",
                      isActive ? "text-primary" : "text-muted hover:text-ink",
                      FOCUS_RING,
                    )
                  }
                >
                  {({ isActive }) => (
                    <>
                      <span
                        className={cn(
                          "flex h-7 w-12 items-center justify-center rounded-full transition-colors duration-150",
                          isActive && "bg-primary/10",
                        )}
                      >
                        <Icon className="h-5 w-5" aria-hidden="true" />
                      </span>
                      <span className="max-w-full truncate leading-tight">{item.label}</span>
                    </>
                  )}
                </NavLink>
              </li>
            );
          })}
        </ul>
      </nav>
    </div>
  );
}
