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

/**
 * Responsive mobile-first application shell with a solid top header,
 * desktop side navigation, semantic `<main>`, and mobile bottom tab bar.
 */
export function AppLayout() {
  const { language, setLanguage, t } = useLanguage();
  const location = useLocation();
  const { isConfigured, isLoading: isAuthLoading, user } = useAuth();

  const navItems = [
    { to: "/", label: t.nav.home, icon: Home, end: true },
    { to: "/machines", label: t.nav.machines, icon: Box, end: false },
    { to: "/shopping", label: t.nav.shopping, icon: ShoppingBasket, end: false },
    { to: "/fleet", label: t.nav.fleet, icon: Map, end: false },
    { to: "/insights", label: t.nav.insights, icon: BarChart3, end: false },
    { to: "/settings", label: t.nav.settings, icon: Settings, end: false },
  ];

  // Guests get a "Sign in" button in the header (except on the sign-in page itself).
  const showSignIn = isConfigured && !isAuthLoading && !user && location.pathname !== "/login";

  const nextLanguage = language === "en" ? "ms" : "en";
  const switchLabel = language === "en" ? t.language.switchToMs : t.language.switchToEn;

  return (
    <div className="min-h-screen bg-canvas text-ink">
      <header className="sticky top-0 z-20 border-b border-border bg-surface">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3 sm:px-6">
          <div className="flex items-center gap-2.5">
            <Box className="h-5 w-5 text-primary" aria-hidden="true" />
            <div>
              <p className="font-display text-base font-bold leading-tight tracking-tight text-ink">
                {t.appName}
              </p>
              <p className="hidden text-xs text-muted sm:block">{t.appSubtitle}</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {showSignIn && (
              <Link
                to="/login"
                className="inline-flex min-h-9 items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-white transition-colors duration-150 hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
              >
                <LogIn className="h-4 w-4" aria-hidden="true" />
                <span>{t.nav.signIn}</span>
              </Link>
            )}
            <button
              type="button"
              onClick={() => setLanguage(nextLanguage)}
              aria-label={switchLabel}
              className="inline-flex min-h-9 cursor-pointer items-center gap-2 rounded-md border border-border bg-surface px-3 py-1.5 text-sm font-medium text-ink transition-colors duration-150 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            >
              <Languages className="h-4 w-4 text-primary" aria-hidden="true" />
              <span className="hidden sm:inline">{switchLabel}</span>
              <span className="sm:hidden" aria-hidden="true">
                {nextLanguage === "ms" ? "BM" : "EN"}
              </span>
            </button>
          </div>
        </div>
      </header>

      <div className="mx-auto flex max-w-6xl gap-6 px-4 pb-24 pt-6 sm:px-6 lg:pb-12">
        <nav
          aria-label={t.nav.primaryLabel}
          className="hidden w-56 shrink-0 lg:block"
        >
          <ul className="space-y-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              return (
                <li key={item.to}>
                  <NavLink
                    to={item.to}
                    end={item.end}
                    className={({ isActive }) =>
                      cn(
                        "flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
                        isActive
                          ? "bg-primary-soft text-primary"
                          : "text-muted hover:bg-slate-100 hover:text-ink",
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
        <div className="mx-auto max-w-6xl px-6 py-4 text-xs text-muted">
          {t.footer.note}
        </div>
      </footer>

      <nav
        aria-label={t.nav.mobileLabel}
        className="fixed inset-x-0 bottom-0 z-20 border-t border-border bg-surface lg:hidden"
      >
        <ul className="grid grid-cols-6">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <li key={item.to}>
                <NavLink
                  to={item.to}
                  end={item.end}
                  className={({ isActive }) =>
                    cn(
                      "flex flex-col items-center gap-1 py-2.5 text-xs font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
                      isActive ? "text-primary" : "text-muted hover:text-ink",
                    )
                  }
                >
                  <Icon className="h-5 w-5" aria-hidden="true" />
                  <span className="text-center leading-tight">{item.label}</span>
                </NavLink>
              </li>
            );
          })}
        </ul>
      </nav>
    </div>
  );
}
