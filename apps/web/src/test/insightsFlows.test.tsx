import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { DecisionMonitoring } from "../features/insights/insightsApi";
import { buildOwnerInsights, type OwnerInsights, type OwnerInsightsLoad } from "../features/insights/ownerReport";
import { LanguageProvider, type LanguageCode } from "../i18n/LanguageContext";
import { HowItWorksPage } from "../pages/HowItWorksPage";
import { InsightsPage } from "../pages/InsightsPage";
import type { BenchmarkPolicyRow, EvaluationReportResponse, FleetBenchmarkResponse, ForecastSeriesResponse } from "../types/api";

/** Insights is for signed-in owners; tests sign in unless they set `auth.user` to null. */
const auth = vi.hoisted(() => ({ user: { id: "owner-test" } as { id: string } | null }));
vi.mock("../features/auth/useAuth", () => ({
  useAuth: () => ({ isConfigured: true, isLoading: false, user: auth.user }),
}));

/** The owner's own report: the real calculation, fed from fixed rows instead of Supabase. */
const owner = vi.hoisted(() => ({
  load: (): Promise<OwnerInsightsLoad> => Promise.reject(new Error("owner report not set")),
}));
vi.mock("../features/insights/ownerReport", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../features/insights/ownerReport")>()),
  loadOwnerInsights: () => owner.load(),
}));

const DAY_MS = 24 * 60 * 60 * 1000;

/** One machine with two products: sales over two weeks, one item sold out, one urgent repair. */
function sampleOwnerReport(withSales = true): OwnerInsights {
  const now = new Date();
  const slot = { machine_id: "m1", category: "chilled_beverage" as const, capacity: 10, wholesale_cost_rm: 1, retail_price_rm: 3, empty_earlier_flag: false };
  const machines = [{
    id: "m1", machine_code: "VM-01", name: "Library", location_name: "", district: "", status: "active",
    created_at: now.toISOString(), stock_checked_at: now.toISOString(),
    slots: [
      { ...slot, id: "s1", selection_code: "A1", sku_code: "A1", product_name: "Mineral water", current_stock: 0 },
      { ...slot, id: "s2", selection_code: "A2", sku_code: "A2", product_name: "Potato chips", current_stock: 6 },
    ],
  }];
  const sale = (slotId: string, units: number, daysAgo: number) => ({
    machine_id: "m1", slot_id: slotId, units_sold: units, revenue_rm: units * 3,
    sold_at: new Date(now.getTime() - daysAgo * DAY_MS).toISOString(),
  });
  // The sale 16 days ago is before last week began, so the two weeks can be compared.
  const sales = withSales ? [sale("s1", 4, 1), sale("s2", 2, 2), sale("s1", 5, 9), sale("s1", 1, 16)] : [];
  return buildOwnerInsights(machines, sales, [{ machineId: "m1", kind: "issue", issueType: "coil_jam", urgent: true }], now);
}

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
  model_version: "v1.0-lgbm-quantile-kaggle",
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
    policy_key: "fixed_3day", policy_name: "Fixed 3-Day Schedule", visits: 4, total_distance_km: 12.3, missed_sales_rm: 4.5,
    emergency_repairs: 1, total_cost_rm: 34.56, automated_tasks_pct: 85,
  }],
};

/** Renders the real page and API client with deterministic Vite-compatible responses. */
function openInsights({
  language = "en", trained = true, benchmarkFails = false, page = "insights",
  benchmarkResponse, modelVersion = MONITORING.model_version,
}: {
  language?: LanguageCode;
  trained?: boolean;
  benchmarkFails?: boolean;
  benchmarkResponse?: Response;
  modelVersion?: string;
  /** Insights (owner data) or How VendraLoop works (sample, simulated and public test data). */
  page?: "insights" | "how";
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
        return Response.json(trained ? { ...MONITORING, model_version: modelVersion } : {
          ...MONITORING, total_predictions_logged: 0, avg_latency_ms: 0,
          storage_backend: "in_memory", live_mae_units: null, empirical_upper_coverage_p90: null,
        });
      case "/api/v1/ops/benchmark":
        if (benchmarkFails && !benchmarkRequested) {
          benchmarkRequested = true;
          return Response.json({}, { status: 501 });
        }
        return benchmarkResponse ?? Response.json(BENCHMARK);
      default:
        throw new Error(`Unexpected insights request ${path}`);
    }
  });

  render(
    <MemoryRouter>
      <LanguageProvider initialLanguage={language}>{page === "how" ? <HowItWorksPage /> : <InsightsPage />}</LanguageProvider>
    </MemoryRouter>,
  );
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
    await import("../features/insights/DailySalesChart");
  });

  beforeEach(() => {
    owner.load = () => Promise.resolve({ status: "complete", report: sampleOwnerReport() });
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

  it("shows only the owner's own report on Insights, with a link to How VendraLoop works", async () => {
    const fetch = openInsights();
    expect(await screen.findByText("Sales, last 7 full days")).toBeInTheDocument();
    // 6 items x RM 3 this week; 5 items the week before (RM 15), so 20% more.
    expect(screen.getByText("Sales, last 7 full days").nextElementSibling).toHaveTextContent("RM 18.00");
    expect(screen.getByText("20% more than the week before")).toBeInTheDocument();
    // Profit: RM 18 minus 6 items x RM 1 buy price.
    expect(screen.getByText("Estimated profit, last 7 full days").nextElementSibling).toHaveTextContent("RM 12.00");
    expect(screen.getByText(/Library · VM-01/)).toBeInTheDocument();
    expect(screen.getByText("Urgent")).toBeInTheDocument();
    expect(screen.getByText("Sold-out items: 1. Machines affected: 1.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Make the shopping list" })).toHaveAttribute("href", "/shopping");
    expect(within(screen.getByRole("list", { name: "Best sellers" })).getByText("Mineral water")).toBeInTheDocument();
    // Fewer than 4 products: no slow-seller list rather than a misleading one.
    expect(screen.queryByText("Slow sellers")).not.toBeInTheDocument();

    // No sample, simulated or public test data on Insights, and no calls for it.
    expect(screen.queryByText(/Simulated demo sales/)).not.toBeInTheDocument();
    expect(screen.queryByRole("table", { name: "Fleet strategy scoreboard" })).not.toBeInTheDocument();
    expect(fetch).not.toHaveBeenCalled();
    expect(screen.getByRole("link", { name: "How are the estimates worked out?" })).toHaveAttribute("href", "/how-it-works");
  });

  it("reveals the loaded sections in order and leaves long names free to wrap", async () => {
    let finish!: (result: OwnerInsightsLoad) => void;
    const pending = new Promise<OwnerInsightsLoad>((resolve) => { finish = resolve; });
    owner.load = () => pending;
    openInsights();
    expect(screen.getByText("Loading your sales…").closest("[data-reveal]")).toBeNull();
    // The bottom link waits for the report, so it cannot fade in under the loading placeholder first.
    expect(screen.queryByRole("link", { name: "How are the estimates worked out?" })).not.toBeInTheDocument();

    const report = sampleOwnerReport();
    const longName = "VeryLongProductName".repeat(6);
    report.bestSellers = [{ ...report.bestSellers[0], productName: longName }];
    finish({ status: "complete", report });

    const overview = (await screen.findByText("Sales, last 7 full days")).closest("section");
    const attention = screen.getByRole("heading", { name: "Needs your attention" }).closest("section");
    const sales = screen.getByRole("heading", { name: "Daily sales (RM), last 14 days" }).closest("section");
    expect(overview).toHaveAttribute("data-reveal", "");
    expect(overview?.parentElement).toHaveAttribute("data-reveal-group", "");
    expect(overview?.nextElementSibling).toBe(attention);
    expect(attention).toHaveAttribute("data-reveal", "");
    expect(attention?.nextElementSibling).toBe(sales);
    expect(sales).toHaveAttribute("data-reveal", "");
    const howLink = screen.getByRole("link", { name: "How are the estimates worked out?" }).closest("[data-reveal]");
    expect(howLink?.parentElement).toBe(overview?.parentElement);
    expect(howLink?.nextElementSibling).toBeNull();
    expect(screen.getByText(longName)).toHaveClass("wrap-anywhere");
  });

  it("explains an empty report in BM and still lists what needs attention", async () => {
    const report = sampleOwnerReport(false);
    const longName = "MesinPerpustakaan".repeat(8);
    report.needsRepair = [{ ...report.needsRepair[0], name: longName }];
    owner.load = () => Promise.resolve({ status: "complete", report });
    openInsights({ language: "ms" });
    expect(await screen.findByText("Belum ada jualan disimpan")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Pergi ke Mesin" })).toHaveAttribute("href", "/machines");
    expect(screen.getByText("Perlu perhatian anda")).toBeInTheDocument();
    expect(screen.getByText(`${longName} · VM-01`).parentElement).toHaveClass("wrap-anywhere");
    expect(screen.queryByText("RM 0.00")).not.toBeInTheDocument();
  });

  it("keeps known machine problems visible when sales fail and retries sales", async () => {
    const report = sampleOwnerReport();
    const load = vi.fn<() => Promise<OwnerInsightsLoad>>()
      .mockResolvedValueOnce({ status: "salesUnavailable", report })
      .mockResolvedValueOnce({ status: "complete", report });
    owner.load = load;
    openInsights();

    expect(await screen.findByRole("alert")).toHaveTextContent("Your sales could not be loaded.");
    expect(screen.getByText("Sold-out items: 1. Machines affected: 1.")).toBeInTheDocument();
    expect(screen.queryByText("Sales, last 7 full days")).not.toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Sales, last 7 full days")).toBeInTheDocument();
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("shows a friendly error and retries the owner report", async () => {
    let calls = 0;
    owner.load = () => {
      calls += 1;
      return calls === 1
        ? Promise.reject(new Error("network"))
        : Promise.resolve({ status: "complete", report: sampleOwnerReport() });
    };
    openInsights();
    expect(await screen.findByText("Your sales could not be loaded. Please try again.")).toBeInTheDocument();
    const user = userEvent.setup();
    const retry = screen.getAllByRole("button", { name: "Try again" })[0];
    await user.click(retry);
    expect(await screen.findByText("Sales, last 7 full days")).toBeInTheDocument();
  });

  it("How VendraLoop works: renders every source with its own label", async () => {
    const fetch = openInsights({ page: "how" });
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
    expect(screen.getByText("Version").nextElementSibling).toHaveTextContent(/^1\.0$/);
    const benchmark = await screen.findByRole("table", { name: "Fleet strategy scoreboard" });
    expect(benchmark.closest("section")).toHaveAttribute("data-sample", "true");
    expect(within(benchmark).getByRole("columnheader", { name: "Strategy" })).toHaveAttribute("scope", "col");
    expect(within(benchmark).getByText("85%")).toBeInTheDocument();
    expect(fetch).toHaveBeenCalledTimes(4);
    // Every part says where its data comes from, and that none of it is the owner's.
    expect(screen.getByText(/Nothing on this page comes from your machines/)).toBeInTheDocument();
    for (const tag of ["Sample data", "Simulated test", "Public test data"]) {
      expect(screen.getByText(tag)).toBeInTheDocument();
    }
    const topics = screen.getByRole("navigation", { name: "On this page" });
    expect(within(topics).getByRole("link", { name: "Trip planning" }))
      .toHaveAttribute("href", "#how-trips");
    const route = within(screen.getByRole("region", { name: "One trip for refills and repairs" }));
    const example = route.getByRole("group", { name: "Fleet map and trips example" });
    expect(example).toHaveAttribute("data-sample", "true");
    await userEvent.setup().click(within(example).getByRole("button", { name: "Show stop 2" }));
    expect(within(example).getByRole("status")).toHaveTextContent("Check the cooling");
    expect(fetch).toHaveBeenCalledTimes(4);
  });

  it("How VendraLoop works opens for guests too", async () => {
    auth.user = null;
    openInsights({ page: "how" });
    expect(await screen.findByRole("heading", { level: 1, name: "How VendraLoop works" })).toBeInTheDocument();
    expect(screen.queryByText("Sign in to see your insights")).not.toBeInTheDocument();
    expect(await screen.findByText(/Simulated demo sales/)).toBeInTheDocument();
    auth.user = { id: "owner-test" };
  });

  it.each([
    {
      language: "en", title: "Fleet strategy scoreboard", versionLabel: "Version",
      labels: ["Visit every 3 days", "Alerts at 30% stock", "Separate refill and repair trips", "VendraLoop combined trip", "Other method"],
      modelVersion: "v2.3.1-private-suffix", visibleVersion: "2.3.1",
    },
    {
      language: "ms", title: "Perbandingan cara urus banyak mesin", versionLabel: "Versi",
      labels: ["Lawatan setiap 3 hari", "Makluman pada baki stok 30%", "Lawatan isi stok dan baiki mesin berasingan", "Lawatan gabungan VendraLoop", "Kaedah lain"],
      modelVersion: "private_model_identifier", visibleVersion: "Tiada maklumat",
    },
  ] as const)("localises benchmark labels and keeps raw model metadata out of $language", async ({
    language, title, versionLabel, labels, modelVersion, visibleVersion,
  }) => {
    const policyKeys = [
      "fixed_3day", "basic_30pct", "separate_refill_repair", "vendraloop_combined",
    ] satisfies BenchmarkPolicyRow["policy_key"][];
    const policies: BenchmarkPolicyRow[] = policyKeys.map((policy_key) => ({
      ...BENCHMARK.policies[0], policy_key, policy_name: `raw_${policy_key}`,
    }));
    const unknownPolicy = { ...BENCHMARK.policies[0], policy_key: "new_solver_v9", visits: 9 };
    const benchmarkResponse = Response.json({ ...BENCHMARK, policies: [...policies, unknownPolicy] });
    openInsights({ language, page: "how", benchmarkResponse, modelVersion });

    const table = await screen.findByRole("table", { name: title });
    expect(table.closest("section")).toHaveAttribute("data-sample", "true");
    expect(within(table).getAllByRole("rowheader").map((cell) => cell.textContent)).toEqual(labels);
    expect(within(table).queryByText(/raw_|new_solver|Fixed 3-Day Schedule/)).not.toBeInTheDocument();
    const unknownRow = within(table).getByRole("rowheader", { name: labels[4] }).closest("tr")!;
    expect(within(unknownRow).getByText("9")).toBeInTheDocument();
    expect(within(unknownRow).getByText("85%")).toBeInTheDocument();
    expect((await screen.findByText(versionLabel)).nextElementSibling?.textContent).toBe(visibleVersion);
    expect(screen.queryByText(modelVersion)).not.toBeInTheDocument();
  });

  it("How VendraLoop works: keeps benchmark errors isolated and retries only that source", async () => {
    const fetch = openInsights({ benchmarkFails: true, page: "how" });
    expect(await screen.findByRole("alert")).toHaveTextContent(/data source is currently unavailable/i);
    expect((await screen.findByText("Version")).nextElementSibling).toHaveTextContent(/^1\.0$/);
    expect(await screen.findByText("30.5%")).toBeInTheDocument();
    expect(screen.queryByText("Visit every 3 days")).not.toBeInTheDocument();

    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Visit every 3 days")).toBeInTheDocument();
    expect(fetch).toHaveBeenCalledTimes(5);
  });

  it("How VendraLoop works: localises sources and hides test numbers when the report is not ready", async () => {
    openInsights({ language: "ms", trained: false, page: "how" });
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

    render(<MemoryRouter><LanguageProvider initialLanguage="en"><HowItWorksPage /></LanguageProvider></MemoryRouter>);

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
