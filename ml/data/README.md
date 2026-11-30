# Offline Training Data Provenance (`ml/data/`)

Do not commit large raw datasets or private pilot exports into Git.

## Strict Three-Tier Data Policy

1. **Tier 1 — Real Public Benchmark Data (Kaggle Central NJ Vending Machine Sales)**
   - Contains real vending sales transactions (`Device ID`, `Location`, `Product`, `Category`, `TransDate`, `RPrice`, `RQty`).
   - **Important:** This dataset does **not** include historical slot capacity, physical inventory levels, or observed stockout timestamps. Never claim otherwise.
2. **Tier 2 — Counterfactual Inventory Replay (Simulation Layer)**
   - Replays untouched chronological holdout sales through a transparent simulated slot inventory model (`ml/decision_eval.py`) to compare downstream RM operational cost across policies.
3. **Tier 3 — Real Pilot Observations (Cold-Start Regime)**
   - New machines start with `< 14` days of local history and route explicitly through `backend/app/decision_engine/cold_start.py` (`inference_mode: "cold_start_prior"`) until sufficient local records accumulate.
