import { lazy, Suspense, type ReactNode } from "react";
import { Route, Routes } from "react-router-dom";
import { AppLayout } from "../components/AppLayout";
import { LoadingState } from "../components/LoadingState";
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
// downloaded only when opened. Phones on mobile data open Home much faster.
const FleetPage = lazy(() =>
  import("../pages/FleetPage").then((module) => ({ default: module.FleetPage })),
);
const InsightsPage = lazy(() =>
  import("../pages/InsightsPage").then((module) => ({ default: module.InsightsPage })),
);

/** Shows the usual loading placeholder while a page's code downloads. */
function PageLoader({ children }: { children: ReactNode }) {
  const { t } = useLanguage();
  return <Suspense fallback={<LoadingState message={t.common.loadingPage} />}>{children}</Suspense>;
}

/** Application route tree wrapped inside the shared responsive AppLayout. */
export function AppRoutes() {
  return (
    <Routes>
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
