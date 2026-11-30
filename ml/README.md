# VendraLoop Offline ML Pipeline (`ml/`)

This directory holds offline preprocessing, conformal calibration, training, and decision-focused evaluation scripts—kept strictly separate from live FastAPI inference (`backend/app/decision_engine/`).

## Modules
- `preprocess.py` — Daily demand panel aggregation with zero-sale day filling, `shift(1)` leak-free lag features, and chronological train/val/test splitting.
- `conformal.py` — One-sided Split Conformal Quantile calibration helpers.
- `train.py` — CLI runner training LightGBM `P50/P80/P90` models on a real transaction CSV and saving `.joblib` artefacts + `evaluation_report.json`.
- `decision_eval.py` — Statistical accuracy metrics (`mae`, `rmse`, `wape`, `pinball_loss`, `empirical_upper_coverage`) and counterfactual inventory replay simulation.
