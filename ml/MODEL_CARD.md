# VendraLoop Model Card (`ml/MODEL_CARD.md`)

> **Current Status:** Phase 1 Base System — **Not Yet Trained**.  
> No `.joblib` model artefacts or offline evaluation numbers have been fabricated. Populate the evaluation table below only after running `python -m ml.train` on real chronological transaction splits in Phase 2.

## Model Overview
- **Intended Task:** SKU-level daily demand quantile forecasting (`P50`, `P80`, `P90`) supporting Newsvendor replenishment sizing and Next-Best-Visit recommendations.
- **Primary Algorithm:** LightGBM Quantile Regression (`objective="quantile"`) with optional Split Conformal calibration offset on a chronological validation split.
- **Cold-Start Fallback:** Empirical-Bayes category shrinkage (`backend/app/decision_engine/cold_start.py`) for machines with `< 14` days of local sales history.

## Evaluation Protocol (To Be Populated in Phase 2)
- **Split Method:** Strict chronological 60% Train / 20% Calibration-Validation / 20% Holdout Test (zero random shuffling).
- **Metrics:** MAE, RMSE, WAPE (preferred over MAPE due to zero-sales days), Pinball Loss (`Q80`/`Q90`), Empirical Upper Coverage (%), and Counterfactual Inventory Replay Cost (RM).
- **Baselines:** Seasonal Naive (`y_{t-7}`), 7-Day Moving Average (`MA-7`), and Uncalibrated MSE Regression.

## Known Limitations
- Finite-sample conformal coverage guarantees assume exchangeable data; temporal drift in vending demand means coverage must be monitored empirically in `prediction_logs`.
- Public benchmark data reflects US locations; local Malaysian machines rely on cold-start priors until local transaction history accumulates.
