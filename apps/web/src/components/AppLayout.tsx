import { useEffect } from "react";
import { Link, NavLink, Outlet, useLocation } from "react-router-dom";
import {
  BarChart3,
  Bell,
  Box,
  Home,
  Languages,
  LogIn,
  Map,
  Settings,
  ShoppingBasket,
  type LucideIcon,
} from "lucide-react";
import { AppLogo } from "./AppLogo";
import { AppFooter } from "./AppFooter";
import { DemoAccountNotice } from "../features/auth/DemoAccountNotice";
import { NotificationBell } from "../features/notifications/NotificationBell";
import { NotificationsProvider, useNotifications } from "../features/notifications/NotificationsContext";
import { useAuth } from "../features/auth/useAuth";
import { LegalAccess } from "../features/legal/LegalAccess";
import { useLanguage } from "../i18n/LanguageContext";
import { wakeServer } from "../lib/api";
import { cn } from "../lib/cn";
import { formatText } from "../lib/format";
import { useRevealOnRoute } from "../lib/useReveal";
import { LoadingState } from "./LoadingState";

const FOCUS_RING =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";

/**
 * Responsive app shell, mobile first:
 * - Phones: compact header (logo, Sign in or alerts bell, language, Settings gear) and a
 *   5-tab bottom bar with a pill on the active tab, padded for the phone's home bar.
 * - Desktop (lg+): full-width header (logo at the far left, buttons at the far
 *   right), a full-height menu rail fixed to the left edge with all 6 pages
 *   (plus Alerts for signed-in owners),
 *   and the page content centred in the remaining space (capped for reading).
 */
export function AppLayout() {
  const { t } = useLanguage();
  const { pathname } = useLocation();
  const { isLoading, user } = useAuth();

  // Password recovery is allowed before acceptance, without loading owner navigation or alerts.
  if (pathname === "/reset-password") {
    return (
      <div className="mx-auto max-w-7xl px-4 py-5 sm:px-6 sm:py-8">
        <main><Outlet /></main>
        <AppFooter />
      </div>
    );
  }
  if (isLoading) {
    return <main className="mx-auto max-w-xl p-4"><LoadingState message={t.auth.checking} /></main>;
  }
  if (!user) return <AppShell />;

  return <LegalAccess key={user.id}><AppShell /></LegalAccess>;
}

/** Renders the responsive navigation after the owner gate has finished. */
function AppShell() {
  const { language, setLanguage, t } = useLanguage();
  const location = useLocation();
  const { isConfigured, isLoading: isAuthLoading, user } = useAuth();
  useRevealOnRoute(location.pathname);

  // Start waking the server at once, so Home's next-visit plan is quicker.
  useEffect(() => {
    wakeServer();
  }, []);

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

  // Guests get a "Sign in" button in the header (except on the sign-in page itself).
  const showSignIn = isConfigured && !isAuthLoading && !user && location.pathname !== "/login";

  const nextLanguage = language === "en" ? "ms" : "en";
  const switchLabel = language === "en" ? t.language.switchToMs : t.language.switchToEn;

  return (
    <NotificationsProvider>
    <div className="min-h-screen text-ink">
      {/* Frosted glass bars (see `.glass` in index.css): the galaxy background shows through, blurred. */}
      <header className="glass sticky top-0 z-20 border-b border-black/5">
        <div className="flex h-16 items-center justify-between gap-3 px-4 sm:px-6">
          <Link to="/" className={cn("flex min-w-0 items-center gap-2.5 rounded-md", FOCUS_RING)}>
            <AppLogo />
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
            {/* Signed-in owners: alerts bell with the unread count (updates live). */}
            {user && <NotificationBell />}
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

      <div className="lg:flex">
        {/* Desktop menu rail: pinned to the left edge, full height under the header. */}
        <nav
          aria-label={t.nav.primaryLabel}
          className="glass sticky top-16 hidden h-[calc(100dvh-4rem)] w-64 shrink-0 flex-col self-start border-r border-black/5 px-3 py-4 lg:flex"
        >
          <ul className="space-y-1">
            {tabs.map((item) => (
              <li key={item.to}>
                <SideNavLink {...item} />
              </li>
            ))}
            {user && (
              <li>
                <AlertsSideNavLink />
              </li>
            )}
          </ul>
          <div className="mt-auto border-t border-border pt-3">
            <SideNavLink {...settingsItem} />
          </div>
        </nav>

        <div className="min-w-0 flex-1 px-4 pb-[calc(7rem+env(safe-area-inset-bottom))] pt-5 sm:px-6 sm:pt-6 lg:px-10 lg:pb-10 lg:pt-8">
          <main className="mx-auto max-w-7xl">
            <DemoAccountNotice />
            <Outlet />
          </main>
          <AppFooter />
        </div>
      </div>

      <nav
        aria-label={t.nav.mobileLabel}
        className="glass fixed inset-x-0 bottom-0 z-20 border-t border-black/5 pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] lg:hidden"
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
    </NotificationsProvider>
  );
}

interface SideNavLinkProps {
  to: string;
  label: string;
  icon: LucideIcon;
  /** Match the path exactly (used for Home, so it is not active on every page). */
  end: boolean;
  /** Short words shown at the end of the row, e.g. "3 new". */
  badge?: string;
}

/**
 * Desktop menu row for the Alerts page, with the live unread count in words
 * ("3 new"), so the count never relies on colour alone. Phones reach Alerts
 * through the header bell, so the bottom bar keeps its 5 tabs.
 */
function AlertsSideNavLink() {
  const { t } = useLanguage();
  const { unreadCount } = useNotifications();
  const badge = unreadCount ? formatText(t.nav.alertsNew, { count: unreadCount }) : undefined;
  return <SideNavLink to="/notifications" label={t.nav.alerts} icon={Bell} end={false} badge={badge} />;
}

/**
 * Desktop side menu row styled like a vending keypad key: the icon sits on a
 * small key tile that turns solid cobalt on the active page, with the label in
 * bold. The active state is also announced via `aria-current="page"`.
 */
function SideNavLink({ to, label, icon: Icon, end, badge }: SideNavLinkProps) {
  return (
    <NavLink
      to={to}
      end={end}
      className={({ isActive }) =>
        cn(
          "flex min-h-11 items-center gap-3 rounded-xl px-2 py-1.5 text-sm transition-colors duration-150",
          isActive
            ? "bg-primary-soft font-semibold text-primary"
            : "font-medium text-muted hover:bg-black/[0.04] hover:text-ink",
          FOCUS_RING,
        )
      }
    >
      {({ isActive }) => (
        <>
          <span
            className={cn(
              "flex h-8 w-8 shrink-0 items-center justify-center rounded-md transition-colors duration-150",
              isActive ? "bg-primary text-white" : "bg-white/80 text-muted ring-1 ring-black/5",
            )}
          >
            <Icon className="h-4 w-4" aria-hidden="true" />
          </span>
          <span className="min-w-0 truncate">{label}</span>
          {badge && (
            <span className="ml-auto shrink-0 rounded-full bg-primary px-2 py-0.5 text-[11px] font-semibold text-white">
              {badge}
            </span>
          )}
        </>
      )}
    </NavLink>
  );
}
