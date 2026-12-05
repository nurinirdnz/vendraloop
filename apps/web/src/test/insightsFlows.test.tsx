import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { DecisionMonitoring } from "../features/insights/insightsApi";
import { LanguageProvider, type LanguageCode } from "../i18n/LanguageContext";
import { InsightsPage } from "../pages/InsightsPage";
import type { EvaluationReportResponse, FleetBenchmarkResponse, ForecastSeriesResponse } from "../types/api";

/** Insights is for signed-in owners; tests sign in unless they set `auth.user` to null. */
const auth = vi.hoisted(() => ({ user: { id: "owner-test" } as { id: string } | null }));
vi.mock("../features/auth/useAuth", () => ({
  useAuth: () => ({ isConfigured: true, isLoading: false, user: auth.user }),
}));

const EVALUATION: EvaluationReportResponse = {
  status: "ready",
  provenance: { tier_1_dataset: "Kaggle Central NJ Vending Machine Sales" },
  split_dates: { test_start: "2022-10-20", test_end: "2022-12-31" },
  baselines: { moving_average_7d: { mae: 3.3, rmse: 4.4, wape: 0.5 } },
  model_metrics: {
    mae: 1.2, rmse: 2.2, wape: 0.305, pinball_p80: 0.19, pinball_p90: 0.28,
    empirical_coverage_p80: 0.75, empirical_coverage_p90: 0.88,
  },
  counterfactual_replay: [{
    policy_name: "Replay policy", visits_triggered: 15, total_missed_units: 2, stockout_days: 1,
    simulated_total_cost_rm: 123.45,
  }],
  caveats: [],
};

const FORECAST: ForecastSeriesResponse = {
  machine_id: "VM-04",
  sku_code: "SKU-ICED-COFFEE",
  is_sample: true,
  points: [{
    date: "2026-11-19", actual_units: 5, naive_ma7: 4,
    vendraloop_p50: 6, vendraloop_p90: 8, empty_earlier_flag: true,
  }, {
    date: "2026-11-20", actual_units: 6, naive_ma7: 4.5,
    vendraloop_p50: 6.5, vendraloop_p90: 8.5, empty_earlier_flag: false,
  }],
};

const MONITORING: DecisionMonitoring = {
  model_version: "fixture-model",
  artefacts_loaded: true,
  storage_backend: "supabase",
  total_predictions_logged: 10,
  cold_start_predictions: 7,
  ml_predictions: 3,
  avg_latency_ms: 1.25,
  actuals_backfilled_count: 2,
  live_mae_units: 0.5,
  empirical_upper_coverage_p90: 0.75,
};

const BENCHMARK: FleetBenchmarkResponse = {
  provenance: "simulated_shah_alam_benchmark",
  disclaimer_en: "The same simulated demand is applied to every strategy.",
  disclaimer_ms: "Permintaan simulasi yang sama digunakan untuk setiap strategi.",
  policies: [{
    policy_name: "Fixed 3-Day Schedule", visits: 4, total_distance_km: 12.3, missed_sales_rm: 4.5,
    emergency_repairs: 1, total_cost_rm: 34.56, automated_tasks_pct: 85,
  }],
};

/** Renders the real page and API client with deterministic Vite-compatible responses. */
function openInsights({ language = "en", trained = true, benchmarkFails = false }: {
  language?: LanguageCode;
  trained?: boolean;
  benchmarkFails?: boolean;
} = {}) {
  let benchmarkRequested = false;
  const fetch = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const path = new URL(String(input)).pathname;
    switch (path) {
      case "/api/v1/decision/evaluation":
        return Response.json(trained ? EVALUATION : { ...EVALUATION, status: "not_trained" });
      case "/api/v1/decision/forecast-series/VM-04/SKU-ICED-COFFEE":
        return Response.json(FORECAST);
      case "/api/v1/decision/monitoring":
        return Response.json(trained ? MONITORING : {
          ...MONITORING, total_predictions_logged: 0, avg_latency_ms: 0,
          storage_backend: "in_memory", live_mae_units: null, empirical_upper_coverage_p90: null,
        });
      case "/api/v1/ops/benchmark":
        if (benchmarkFails && !benchmarkRequested) {
          benchmarkRequested = true;
          return Response.json({}, { status: 501 });
        }
        return Response.json(BENCHMARK);
      default:
        throw new Error(`Unexpected insights request ${path}`);
    }
  });

  render(<LanguageProvider initialLanguage={language}><InsightsPage /></LanguageProvider>);
  return fetch;
}

describe("Insights for guests", () => {
  afterEach(() => {
    auth.user = { id: "owner-test" };
  });

  it("asks a guest to sign in instead of showing any numbers, in EN and BM", async () => {
    auth.user = null;
    const view = render(<MemoryRouter><LanguageProvider initialLanguage="en"><InsightsPage /></LanguageProvider></MemoryRouter>);
    expect(screen.getByText("Sign in to see your insights")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Go to sign in" })).toHaveAttribute("href", "/login");
    view.unmount();

    render(<MemoryRouter><LanguageProvider initialLanguage="ms"><InsightsPage /></LanguageProvider></MemoryRouter>);
    expect(screen.getByText("Log masuk untuk melihat laporan anda")).toBeInTheDocument();
  });
});

describe("VEN-28 insights", () => {
  beforeAll(async () => {
    // Load the real chart module before assertions time the dashboard's API responses.
    await import("../features/insights/ForecastComparisonChart");
  });

  beforeEach(() => {
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(320);
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(288);
    vi.stubGlobal("ResizeObserver", class {
      observe() {}
      disconnect() {}
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("renders all live responses with separate holdout and simulation labels", async () => {
    const fetch = openInsights();
    const forecast = await screen.findByText(/Simulated demo sales/);
    expect(forecast.closest("section")).toHaveAttribute("data-sample", "true");
    expect(forecast.closest("section")?.querySelector("svg.recharts-surface")).not.toBeNull();
    expect(screen.getAllByText("Ran out early").length).toBeGreaterThan(0);
    expect(screen.getByText("UiTM FSKM #04 · Iced coffee")).toBeInTheDocument();
    const holdout = await screen.findByText(/Real Kaggle Central New Jersey/);
    expect(holdout.closest("section")).not.toHaveAttribute("data-sample");
    expect(screen.getByText("30.5%")).toBeInTheDocument();
    expect(screen.getByText("88%")).toBeInTheDocument();
    const replay = screen.getByText(/Simulated inventory and costs/);
    expect(replay.closest("section")).toHaveAttribute("data-sample", "true");
    expect(screen.getByText(/123\.45/)).toBeInTheDocument();
    expect(screen.getByText("fixture-model")).toBeInTheDocument();
    const benchmark = await screen.findByRole("table", { name: "Fleet strategy scoreboard" });
    expect(benchmark.closest("section")).toHaveAttribute("data-sample", "true");
    expect(within(benchmark).getByRole("columnheader", { name: "Strategy" })).toHaveAttribute("scope", "col");
    expect(within(benchmark).getByText("85%")).toBeInTheDocument();
    expect(fetch).toHaveBeenCalledTimes(4);
  });

  it("keeps benchmark errors isolated and retries only that source", async () => {
    const fetch = openInsights({ benchmarkFails: true });
    expect(await screen.findByRole("alert")).toHaveTextContent(/data source is currently unavailable/i);
    expect(await screen.findByText("fixture-model")).toBeInTheDocument();
    expect(await screen.findByText("30.5%")).toBeInTheDocument();
    expect(screen.queryByText("Fixed 3-Day Schedule")).not.toBeInTheDocument();

    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Fixed 3-Day Schedule")).toBeInTheDocument();
    expect(fetch).toHaveBeenCalledTimes(5);
  });

  it("localises provenance and suppresses evaluation numbers when the report is not trained", async () => {
    openInsights({ language: "ms", trained: false });
    expect(await screen.findByText(/Laporan penilaian belum diterbitkan/)).toBeInTheDocument();
    expect(screen.queryByText("WAPE")).not.toBeInTheDocument();
    expect(screen.queryByText(/123\.45/)).not.toBeInTheDocument();
    expect(await screen.findByText(/Perbandingan simulasi 20 mesin Shah Alam/)).toBeInTheDocument();
    expect(screen.getByText(BENCHMARK.disclaimer_ms)).toBeInTheDocument();
    const latency = await screen.findByText("Purata masa respons (ms)");
    expect(latency.nextElementSibling).toHaveTextContent("Tiada maklumat");
  });

  it("maps all known and unknown snake_case policy names to plain everyday wording (VEN-45)", async () => {
    const rawPoliciesEvaluation: EvaluationReportResponse = {
      ...EVALUATION,
      baselines: {
        seasonal_naive_7d: { mae: 0.11, rmse: 0.45, wape: 1.61 },
        moving_average_7d: { mae: 0.1, rmse: 0.34, wape: 1.52 },
        lgbm_mse_point: { mae: 0.11, rmse: 0.33, wape: 1.62 },
        mystery_experimental_policy: { mae: 0.2, rmse: 0.5, wape: 1.8 },
      },
      counterfactual_replay: [
        { policy_name: "seasonal_naive_7d", visits_triggered: 46, total_missed_units: 29, stockout_days: 15, simulated_total_cost_rm: 128826 },
        { policy_name: "moving_average_7d", visits_triggered: 40, total_missed_units: 9, stockout_days: 8, simulated_total_cost_rm: 128105 },
        { policy_name: "lgbm_mse_point", visits_triggered: 41, total_missed_units: 10, stockout_days: 9, simulated_total_cost_rm: 128236 },
        { policy_name: "vendraloop_quantile_lgbm", visits_triggered: 42, total_missed_units: 8, stockout_days: 7, simulated_total_cost_rm: 128470 },
        { policy_name: "unknown_future_model", visits_triggered: 39, total_missed_units: 12, stockout_days: 10, simulated_total_cost_rm: 129000 },
      ],
    };

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const path = new URL(String(input)).pathname;
      if (path === "/api/v1/decision/evaluation") return Response.json(rawPoliciesEvaluation);
      if (path === "/api/v1/decision/forecast-series/VM-04/SKU-ICED-COFFEE") return Response.json(FORECAST);
      if (path === "/api/v1/decision/monitoring") return Response.json(MONITORING);
      if (path === "/api/v1/ops/benchmark") return Response.json(BENCHMARK);
      throw new Error(`Unexpected insights request ${path}`);
    });

    render(<LanguageProvider initialLanguage="en"><InsightsPage /></LanguageProvider>);

    expect(await screen.findByText("VendraLoop (smart buffer)")).toBeInTheDocument();
    expect(screen.getAllByText("Same as last week").length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByText("Other method").length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByText("Total miss compared with total sold (lower is better)").length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByText(/Miss rate/)).not.toBeInTheDocument();

    for (const rawKey of [
      "seasonal_naive_7d",
      "moving_average_7d",
      "lgbm_mse_point",
      "vendraloop_quantile_lgbm",
      "mystery_experimental_policy",
      "unknown_future_model",
    ]) {
      expect(screen.queryByText(rawKey)).not.toBeInTheDocument();
    }
  });
});
