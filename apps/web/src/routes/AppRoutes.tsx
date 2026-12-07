import { lazy, Suspense, useEffect, type ReactNode } from "react";
import { Route, Routes } from "react-router-dom";
import { AppLayout } from "../components/AppLayout";
import { LoadingState } from "../components/LoadingState";
import { LegalDocumentPage } from "../features/legal/LegalDocumentPage";
import { PRIVACY_PATH, TERMS_PATH } from "../features/legal/documents";
import { useLanguage } from "../i18n/LanguageContext";
import { REPORT_PAGE_PATH } from "../lib/customerReports";
import { CustomerReportPage } from "../pages/CustomerReportPage";
import { HomePage } from "../pages/HomePage";
import { HowItWorksPage } from "../pages/HowItWorksPage";
import { LoginPage } from "../pages/LoginPage";
import { MachinesPage } from "../pages/MachinesPage";
import { NotFoundPage } from "../pages/NotFoundPage";
import { NotificationsPage } from "../pages/NotificationsPage";
import { ResetPasswordPage } from "../pages/ResetPasswordPage";
import { SettingsPage } from "../pages/SettingsPage";
import { ShoppingPage } from "../pages/ShoppingPage";

// Fleet (map) and Insights (charts) carry the biggest libraries, so they are
// kept out of the first download. Phones on mobile data open Home much faster.
const loadFleetPage = () => import("../pages/FleetPage");
const loadInsightsPage = () => import("../pages/InsightsPage");
const FleetPage = lazy(() => loadFleetPage().then((module) => ({ default: module.FleetPage })));
const InsightsPage = lazy(() => loadInsightsPage().then((module) => ({ default: module.InsightsPage })));

/** Wait after the app opens before fetching Fleet and Insights in the background (milliseconds). */
const PRELOAD_DELAY_MS = 1500;

/**
 * Fetches the Fleet and Insights code in the background shortly after the app
 * opens, so tapping either tab shows the page and its entrance animation at
 * once, like the other tabs, instead of a blank "Loading page" moment first.
 * A failed fetch is ignored: the page simply downloads again when opened.
 */
function usePreloadHeavyPages(): void {
  useEffect(() => {
    const timer = window.setTimeout(() => {
      loadFleetPage().catch(() => undefined);
      loadInsightsPage().catch(() => undefined);
    }, PRELOAD_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, []);
}

/** Shows the usual loading placeholder while a page's code downloads. */
function PageLoader({ children }: { children: ReactNode }) {
  const { t } = useLanguage();
  return <Suspense fallback={<LoadingState message={t.common.loadingPage} />}>{children}</Suspense>;
}

/** Application route tree wrapped inside the shared responsive AppLayout. */
export function AppRoutes() {
  usePreloadHeavyPages();
  return (
    <Routes>
      <Route path={TERMS_PATH} element={<LegalDocumentPage document="terms" />} />
      <Route path={PRIVACY_PATH} element={<LegalDocumentPage document="privacy" />} />
      {/* Customers open this from a machine's QR sticker: no owner menus around it. */}
      <Route path={`${REPORT_PAGE_PATH}/:token`} element={<CustomerReportPage />} />
      <Route element={<AppLayout />}>
        <Route path="/" element={<HomePage />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/reset-password" element={<ResetPasswordPage />} />
        <Route path="/machines" element={<MachinesPage />} />
        <Route path="/shopping" element={<ShoppingPage />} />
        <Route
          path="/fleet"
          element={
            <PageLoader>
              <FleetPage />
            </PageLoader>
          }
        />
        <Route
          path="/insights"
          element={
            <PageLoader>
              <InsightsPage />
            </PageLoader>
          }
        />
        <Route path="/how-it-works" element={<HowItWorksPage />} />
        <Route path="/notifications" element={<NotificationsPage />} />
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}
