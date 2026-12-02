"""Offline preprocessing and leak-free temporal feature engineering.

Strict provenance rule: Real public transaction logs (such as Kaggle Central NJ
Vending Machine Sales) record sales events only—not historical physical slot
inventory or restock timestamps. Every lag feature strictly shifts by at least
1 day so target leakage cannot occur.
"""

from __future__ import annotations

import numpy as np
import pandas as pd

CANONICAL_COLUMNS: tuple[str, ...] = ("machine_id", "sku_code", "sale_date", "units_sold")

# Column aliases from the public Kaggle Central NJ Vending Machine Sales CSV.
_KAGGLE_COLUMN_ALIASES: dict[str, tuple[str, ...]] = {
    "machine_id": ("machine_id", "device id", "device_id", "machine", "location"),
    "sku_code": ("sku_code", "product", "item", "sku", "category"),
    "sale_date": ("sale_date", "transdate", "trans_date", "transaction_date", "date"),
    "units_sold": ("units_sold", "rqty", "mqty", "quantity", "qty", "units"),
}


def normalize_kaggle_transactions(raw_df: pd.DataFrame) -> pd.DataFrame:
    """Normalise raw Kaggle Central NJ or canonical CSV columns into VendraLoop schema.

    Accepts either already-canonical columns `(machine_id, sku_code, sale_date,
    units_sold)` or raw Kaggle Central NJ columns (`Device ID`, `Product`,
    `TransDate`, `RQty`). Drops rows missing an identifier or valid date and
    clips negative quantities to `0.0`.
    """
    lowered_map = {str(col).strip().lower(): col for col in raw_df.columns}
    resolved: dict[str, str] = {}
    missing: list[str] = []

    for canonical_name, aliases in _KAGGLE_COLUMN_ALIASES.items():
        matched_col = next((lowered_map[a] for a in aliases if a in lowered_map), None)
        if matched_col is None:
            missing.append(canonical_name)
        else:
            resolved[canonical_name] = matched_col

    if missing:
        raise ValueError(f"Missing required transaction columns: {sorted(missing)}")

    cleaned = pd.DataFrame(
        {
            "machine_id": raw_df[resolved["machine_id"]].astype(str).str.strip(),
            "sku_code": raw_df[resolved["sku_code"]].astype(str).str.strip(),
            "sale_date": pd.to_datetime(raw_df[resolved["sale_date"]], errors="coerce").dt.normalize(),
            "units_sold": pd.to_numeric(raw_df[resolved["units_sold"]], errors="coerce")
            .fillna(0.0)
            .clip(lower=0.0),
        }
    )

    valid_mask = (
        cleaned["machine_id"].ne("")
        & cleaned["machine_id"].ne("nan")
        & cleaned["sku_code"].ne("")
        & cleaned["sku_code"].ne("nan")
        & cleaned["sale_date"].notna()
    )
    cleaned = cleaned.loc[valid_mask, list(CANONICAL_COLUMNS)].reset_index(drop=True)
    if cleaned.empty:
        raise ValueError("No valid transaction rows remain after Kaggle column normalisation.")
    return cleaned


def build_daily_demand_panel(transactions_df: pd.DataFrame) -> pd.DataFrame:
    """Aggregate transaction rows into a complete daily `(machine_id, sku_code, sale_date)` panel.

    Explicitly fills operating days with zero recorded transactions using `0`
    so intermittent vending SKUs are not biased upward during model training.
    """
    df = normalize_kaggle_transactions(transactions_df)

    daily = (
        df.groupby(["machine_id", "sku_code", "sale_date"], as_index=False)["units_sold"]
        .sum()
    )

    all_dates = pd.date_range(daily["sale_date"].min(), daily["sale_date"].max(), freq="D")
    pairs = daily[["machine_id", "sku_code"]].drop_duplicates()

    grid = pairs.merge(pd.DataFrame({"sale_date": all_dates}), how="cross")
    panel = grid.merge(daily, on=["machine_id", "sku_code", "sale_date"], how="left")
    panel["units_sold"] = panel["units_sold"].fillna(0.0)
    return panel.sort_values(["machine_id", "sku_code", "sale_date"]).reset_index(drop=True)


def add_leak_free_lag_features(panel_df: pd.DataFrame) -> pd.DataFrame:
    """Add calendar, lag, and rolling demand features computed strictly from past days.

    All lag and rolling columns shift `units_sold` by 1 day before aggregation
    to guarantee zero target leakage at prediction time `t`.
    """
    df = panel_df.sort_values(["machine_id", "sku_code", "sale_date"]).copy()
    grouped = df.groupby(["machine_id", "sku_code"])["units_sold"]

    df["lag_1d"] = grouped.shift(1).fillna(0.0)
    df["lag_7d"] = grouped.shift(7).fillna(0.0)
    df["rolling_mean_7d"] = (
        grouped.transform(lambda s: s.shift(1).rolling(window=7, min_periods=1).mean())
        .fillna(0.0)
    )
    df["rolling_std_7d"] = (
        grouped.transform(lambda s: s.shift(1).rolling(window=7, min_periods=2).std())
        .fillna(0.0)
    )

    dow = df["sale_date"].dt.dayofweek
    df["day_of_week"] = dow
    df["is_weekend"] = (dow >= 5).astype(int)
    df["dow_sin"] = np.sin(2.0 * np.pi * dow / 7.0)
    df["dow_cos"] = np.cos(2.0 * np.pi * dow / 7.0)
    return df


def chronological_split(
    featured_df: pd.DataFrame,
    train_ratio: float = 0.60,
    val_ratio: float = 0.20,
) -> tuple[pd.DataFrame, pd.DataFrame, pd.DataFrame]:
    """Split a time-series DataFrame strictly by calendar date into train/val/test.

    Never shuffles rows randomly; ensures test dates strictly follow validation
    and training dates.
    """
    unique_dates = sorted(featured_df["sale_date"].unique())
    n_dates = len(unique_dates)
    if n_dates < 3:
        raise ValueError("At least 3 distinct calendar dates are required for chronological split.")

    train_end_idx = max(1, int(n_dates * train_ratio))
    val_end_idx = max(train_end_idx + 1, int(n_dates * (train_ratio + val_ratio)))
    val_end_idx = min(val_end_idx, n_dates - 1)

    train_dates = set(unique_dates[:train_end_idx])
    val_dates = set(unique_dates[train_end_idx:val_end_idx])
    test_dates = set(unique_dates[val_end_idx:])

    return (
        featured_df[featured_df["sale_date"].isin(train_dates)].copy(),
        featured_df[featured_df["sale_date"].isin(val_dates)].copy(),
        featured_df[featured_df["sale_date"].isin(test_dates)].copy(),
    )
