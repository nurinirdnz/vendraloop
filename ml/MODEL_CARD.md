# VendraLoop Model Card (`ml/MODEL_CARD.md`)

> **Status:** Trained & Verified (`v1.0-lgbm-quantile-kaggle`)  
> Every metric in this document is reproduced directly from `ml/artifacts/evaluation_report.json`, `ml/artifacts/model_manifest.json`, and `ml/artifacts/conformal_calibration.json` via `python -m ml.train --csv ml/data/vending_machine_sales.csv --out ml/artifacts`, and served live by `GET /api/v1/decision/evaluation`.

---

## 1. Model Overview

- **Model Version:** `v1.0-lgbm-quantile-kaggle`
- **Intended Task:** SKU-level daily demand quantile forecasting (`P50` median, `P80` moderate safety, `P90` peak safety) feeding VendraLoop's Newsvendor replenishment policy and Next-Best-Visit scheduler.
- **Algorithm:** Three compact LightGBM Quantile Regressors (`objective="quantile"`, `alpha in {0.50, 0.80, 0.90}`, `n_estimators=100`, `learning_rate=0.05`, `num_leaves=15`, `min_child_samples=20`, `random_state=42`).
- **Artefact Footprint:** **`55.63 KB`** total compressed `.joblib` (`lgbm_p50.joblib`: `5.72 KB`, `lgbm_p80.joblib`: `17.08 KB`, `lgbm_p90.joblib`: `32.83 KB` — well under the `< 2 MB` Render free-tier budget).
- **Shared Leak-Free Features (`8` total, single source of truth in `backend/app/decision_engine/features.py`):**
  `lag_1d`, `lag_7d`, `rolling_mean_7d`, `rolling_std_7d`, `day_of_week`, `is_weekend`, `dow_sin`, `dow_cos` — strictly shifted by `>= 1` day (`shift(1)`) so day `t` features never read day `t` or future sales.
- **Per-Slot Cold-Start Fallback:** Slots with `< 14` days of local history use Empirical-Bayes category shrinkage (`backend/app/decision_engine/cold_start.py`) and report `slot_inference_mode = "cold_start_prior"`. Mature slots on the same machine continue using `"calibrated_quantile_lgbm"` (machine reports `"hybrid"`).

---

## 2. Strict 3-Tier Data Provenance

| Tier | Source | What It Measures | What It Does **NOT** Claim |
| :--- | :--- | :--- | :--- |
| **Tier 1 (Real Public Benchmark)** | Kaggle Central NJ Vending Machine Sales (`vending_machine_sales.csv`, gitignored; `9,611` clean transactions → `140,525` zero-filled daily rows across `5` machines, `184` SKUs) | Real daily sales transactions (`2022-01-01` → `2022-12-31`) and statistical forecast accuracy | Does **not** contain physical slot inventory levels, restock timestamps, or Malaysian demand patterns |
| **Tier 2 (Counterfactual Simulation)** | Controlled per-slot inventory replay (`ml/decision_eval.py`) on the untouched chronological test stream | Simulated visits, missed units, stockout days, and RM cost across 4 competing policies | Simulated operational estimates only — **not** observed live field profit |
| **Tier 3 (Malaysian Cold-Start Pilot)** | Local Malaysian vending slots (`< 14` days local history) | Empirical-Bayes category priors + owner-flagged `empty_earlier_flag` (`1.25×` bounded uplift) | Conservative starter estimates until local Malaysian sales logs accumulate |

---

## 3. Chronological Evaluation Protocol & Verified Holdout Results

- **Split Method:** Strict calendar-date split (zero random shuffling, zero date overlap):
  - **Train (60%):** `2022-01-01` → `2022-08-07` (`84,315` rows)
  - **Calibration / Validation (20%):** `2022-08-08` → `2022-10-19` (`28,105` rows)
  - **Untouched Holdout Test (20%):** `2022-10-20` → `2022-12-31` (`28,105` rows)
- **Why WAPE instead of MAPE:** Intermittent vending SKUs have many zero-sale operating days, where MAPE divides by zero and is undefined.

### 3.1 Tier 1 — Statistical Holdout Accuracy (`2022-10-20` → `2022-12-31`)

| Policy | MAE *(↓)* | RMSE *(↓)* | WAPE *(↓)* | Pinball P80 *(↓)* | Pinball P90 *(↓)* | Empirical Cov. P80 | Empirical Cov. P90 |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| `seasonal_naive_7d` | 0.1075 | 0.4526 | 1.6141 | 0.0535 | 0.0534 | 96.21% | 96.21% |
| `moving_average_7d` | 0.1013 | 0.3448 | 1.5216 | 0.0505 | 0.0505 | 95.61% | 95.61% |
| `lgbm_mse_point` | 0.1078 | 0.3316 | 1.6199 | 0.0527 | 0.0523 | 95.55% | 95.55% |
| **`vendraloop_quantile_lgbm`** | **0.0661** | 0.3550 | **0.9936** | **0.0470** | **0.0418** | **95.77%** | **96.84%** |

*Key finding:* Although `lgbm_mse_point` achieves a slightly lower RMSE (`0.3316` vs. `0.3550`), `vendraloop_quantile_lgbm` outperforms all three baselines on MAE, WAPE, Pinball P80, and Pinball P90 — directly reducing upper-tail under-forecasting on intermittent sales spikes.

### 3.2 Tier 2 — Counterfactual Inventory Replay (`2022-10-20` → `2022-12-31`, 2-Day Horizon)

| Policy | Visits Triggered | Simulated Missed Units *(↓)* | Simulated Stockout Days *(↓)* | Simulated Total Cost (RM) |
| :--- | :---: | :---: | :---: | :---: |
| `seasonal_naive_7d` | 46 | 29.0 | 15 | 128,826.00 |
| `moving_average_7d` | 40 | 9.0 | 8 | 128,105.25 |
| `lgbm_mse_point` | 41 | 10.0 | 9 | 128,236.00 |
| **`vendraloop_quantile_lgbm`** | 42 | **8.0** | **7** | 128,470.50 |

---

## 4. Newsvendor Economics & Decision Policy Assumptions

Implemented in `backend/app/decision_engine/replenishment_policy.py`:

- **Underage Cost ($c_u$):** Per-unit gross margin in MYR (`max(0, retail_price_rm - wholesale_cost_rm)`).
- **Category-Aware Overage Cost ($c_o$):** Default fraction of wholesale cost (`0.08` for `ambient_snack`, `0.15` for `chilled_beverage`/`coffee_tea`, `0.25` for `fresh_chilled`), floored at `RM 0.10`, or explicit slot override.
- **Critical Fractile ($\alpha^*$):** $\alpha^* = \frac{c_u}{c_u + c_o}$, strictly clamped to `[0.50, 0.90]` so replenishment never extrapolates above `P90`.
- **Multi-Day Horizon Scaling:** Independent-day square-root spread scaling:
  $$Q_{H, \alpha} = H \cdot P_{50} + \sqrt{H} \cdot (P_{\alpha} - P_{50})$$
- **RM Shortage Risk Proxy:** Piecewise-linear quantile integration over `[0, P50]` (50%), `[P50, P80]` (30%), `[P80, P90]` (10%), and `[P90, P90 + (P90 - P80)]` (10%) multiplied by gross margin — explicitly documented as a quantile-approximated risk proxy, not an exact parametric probability distribution.
- **Physical Capacity Bounds:** `0 <= recommended_restock_qty <= capacity - current_stock` enforced on all outputs.

---

## 5. Calibration Diagnostics & Known Limitations

- **Split Conformal Calibration (`ml/artifacts/conformal_calibration.json`):** Both `p80_offset` and `p90_offset` evaluated to `0.0` on the chronological validation split because raw quantile predictions already met empirical target coverage (`val_pinball_before = 0.0532` at P80, `0.0465` at P90).
- **Temporal Exchangeability Caveat:** Finite-sample split-conformal coverage guarantees assume exchangeable (i.i.d.) data. Because vending demand is autocorrelated over time, VendraLoop never claims formal finite-sample guarantees; instead, empirical coverage is tracked live via `GET /api/v1/decision/monitoring` (`empirical_upper_coverage_p90`).
- **Censoring / Stockout Masking:** Public Kaggle logs do not record when a slot physically ran empty; controlled censoring-masking evaluation is transparently deferred. In live operation, owners can toggle *"Ran empty earlier?"* (`empty_earlier_flag=True`) to apply a bounded `1.25×` demand uplift.
- **Geographic Transfer:** Tier 1 training data comes from Central New Jersey (US) machines. Malaysian operators start safely on Empirical-Bayes category priors (`cold_start_prior`) until `>= 14` days of local Malaysian slot history accumulate.
- **Sales-Volume Range (found 6 Dec 2026):** The training panel is very sparse: 95.3% of the 140,525 slot-days sold 0 (mean 0.069 units/day). Only 382 rows had a last-7-day average of 1.5–2.5 units/day, 111 of 2.5–4 and 11 above 4; just 2 rows had a steady non-zero week (`rolling_std_7d = 0`). Tree models do not extrapolate, so for busier slots the quantiles collapse to about 0. Example: a steady 3, 10 or 30 units/day returns P50 = P80 = P90 = 0; the demo sample (about 3 units/day per slot) returned P50 = 0 and P90 about 1.1 on all 80 slots. **Guard:** `DecisionPredictor` uses the model only when a slot's last-7-day average is at most `model_max_recent_daily_mean` (default `1.5` units/day, where training had 5,543 rows at 0.5–1.5); busier slots use the Empirical-Bayes starter estimate built from their own sales and are logged as `cold_start_prior`.
- **Scale-free retraining tested and not adopted (7 Dec 2026):** A one-off offline experiment retrained the P50/P80/P90 models on a scale-free target: sales divided by the slot's last-7-day average, with lags and spread expressed the same way, the same calendar features and the same LightGBM settings. Training used the 13,754 train rows with any sales in the previous week. The result was not good enough to replace the guard:
  - *Steady busy slots:* for a slot selling the same amount every day, it predicted P50 = 2.11 / P90 = 7.16 at 3 units/day and P50 = 7.03 / P90 = 23.85 at 10 units/day. The guard gives P50 = 3.0 / P90 = 4.8 and P50 = 10 / P90 = 16. The usual day is about 30% low, and the busy day is about 2.4× the usual day, which would overstock.
  - *Held-out slot-days with a last-7-day average above 1.5 units/day:* pinball loss was mixed. On test (67 rows) it beat the current model (P50 0.641 vs 0.687, P90 0.429 vs 0.523). On validation (82 rows) it was worse at P90 (0.380 vs 0.270). Samples this small do not support a reliable choice.
  - *Cause:* only 0.07% of training weeks resemble steady daily selling. Most high-average weeks are one-off spikes that fall back towards zero, so no training method can learn steady busy demand from this dataset.
  - The experiment script was not committed. Its numbers are recorded here for transparency.
- **Follow-up:** keep the guard. Retrain on busier data, either the owners' own daily `sales_logs` once several weeks of Malaysian slot history exist (the Tier 3 pilot) or a public dataset with steadily selling machines. Remove the guard only after the new model beats the starter estimate on the holdout checks.

---

## 6. Reproducibility

```powershell
# From repository root (with Kaggle CSV placed at ml/data/vending_machine_sales.csv)
.\backend\.venv\Scripts\python.exe -m ml.train --csv ml/data/vending_machine_sales.csv --out ml/artifacts

# Verify all 34 backend & ML tests
Set-Location backend
.\.venv\Scripts\python.exe -m pytest -v
```
