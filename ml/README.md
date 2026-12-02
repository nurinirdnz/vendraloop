# VendraLoop Offline ML Pipeline (`ml/`)

This directory holds offline preprocessing, conformal calibration, training, and decision-focused evaluation scripts—kept strictly separate from live FastAPI inference (`backend/app/decision_engine/`), while sharing the exact same 8 `FEATURE_COLUMNS` via `backend/app/decision_engine/features.py`.

## Modules
- `preprocess.py` — Kaggle Central NJ column normalisation (`Device ID`, `Product`, `TransDate`, `RQty`), zero-filled daily demand panel, `shift(1)` leak-free lag features, and strict chronological train/val/test splitting.
- `conformal.py` — One-sided Split Conformal Quantile calibration helpers.
- `train.py` — CLI runner training LightGBM `P50`/`P80`/`P90` models + 3 baselines (`seasonal_naive_7d`, `moving_average_7d`, `lgbm_mse_point`) on a real transaction CSV and exporting artefacts.
- `decision_eval.py` — Statistical accuracy metrics (`mae`, `rmse`, `wape`, `pinball_loss`, `empirical_upper_coverage`) and per-slot counterfactual inventory replay simulation.
- `MODEL_CARD.md` — Verified holdout metrics, 3-tier provenance, Newsvendor cost assumptions, and calibration caveats.

## Generated Artefacts (`ml/artifacts/`)
- `lgbm_p50.joblib`, `lgbm_p80.joblib`, `lgbm_p90.joblib` (`55.63 KB` total, `< 2 MB`)
- `model_manifest.json`, `conformal_calibration.json`, `evaluation_report.json`

## Reproducing Offline Training
Place the raw Kaggle Central NJ CSV at `ml/data/vending_machine_sales.csv` (gitignored), then run from the repository root:

```powershell
.\backend\.venv\Scripts\python.exe -m ml.train --csv ml/data/vending_machine_sales.csv --out ml/artifacts
```
