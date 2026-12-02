import { Route, Routes } from "react-router-dom";
import { AppLayout } from "../components/AppLayout";
import { FleetPage } from "../pages/FleetPage";
import { HomePage } from "../pages/HomePage";
import { InsightsPage } from "../pages/InsightsPage";
import { LoginPage } from "../pages/LoginPage";
import { MachinesPage } from "../pages/MachinesPage";
import { NotFoundPage } from "../pages/NotFoundPage";
import { SettingsPage } from "../pages/SettingsPage";
import { ShoppingPage } from "../pages/ShoppingPage";

/** Application route tree wrapped inside the shared responsive AppLayout. */
export function AppRoutes() {
  return (
    <Routes>
      <Route element={<AppLayout />}>
        <Route path="/" element={<HomePage />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/machines" element={<MachinesPage />} />
        <Route path="/shopping" element={<ShoppingPage />} />
        <Route path="/fleet" element={<FleetPage />} />
        <Route path="/insights" element={<InsightsPage />} />
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}
