import { useEffect, useRef, useState } from "react";
import { loadRestockBudget, saveRestockBudget } from "../../lib/ownerSettings";

/** localStorage key prefix for the phone's backup copy of each owner's budget. */
export const BUDGET_STORAGE_PREFIX = "vendraloop.restockBudget.";

/** Wait this long after the owner stops typing before saving to the account (ms). */
export const BUDGET_SAVE_DELAY_MS = 800;

/** Where the budget save is: nothing to say, saved to the account, or kept on this phone only. */
export type BudgetSaveStatus = "idle" | "saved" | "failed";

/**
 * Reads the budget box text: null when empty (no budget), a number of RM when
 * valid, or "invalid" for a negative or non-number amount.
 */
export function parseBudgetText(text: string): number | null | "invalid" {
  if (text.trim() === "") return null;
  const value = Number(text);
  return Number.isFinite(value) && value >= 0 ? value : "invalid";
}

function readLocal(key: string): string {
  try {
    return window.localStorage.getItem(key) ?? "";
  } catch {
    return "";
  }
}

function writeLocal(key: string, text: string): void {
  try {
    if (text.trim() === "") window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, text);
  } catch {
    // Storage can be blocked (private mode); the account copy still works.
  }
}

/**
 * The owner's Restock budget, saved to their account (`owner_settings`) so it
 * follows them to any device, with a backup copy on this phone.
 *
 * - Starts with the phone copy so the box fills straight away, then the
 *   account copy replaces it (it is the latest from any device), unless the
 *   owner has already started typing.
 * - Saves to the account `BUDGET_SAVE_DELAY_MS` after typing stops. Invalid
 *   amounts stay on screen with a warning and are not saved.
 * - If loading or saving fails, the phone copy keeps the box working and the
 *   status says it is saved on this phone only.
 * - `saveChanges = false` (the view-only demo account): the budget can be
 *   typed and used on screen, but nothing is saved to the account or the phone.
 */
export function useSavedBudget(ownerId: string, saveChanges = true): {
  budgetText: string;
  setBudgetText: (value: string) => void;
  saveStatus: BudgetSaveStatus;
} {
  const storageKey = `${BUDGET_STORAGE_PREFIX}${ownerId}`;
  const [budgetText, setText] = useState<string>(() => readLocal(storageKey));
  const [saveStatus, setSaveStatus] = useState<BudgetSaveStatus>("idle");
  const hasTyped = useRef(false);
  // The last text known to match the account, so loading it does not save it back.
  const accountText = useRef<string | null>(null);

  useEffect(() => {
    let active = true;
    loadRestockBudget(ownerId)
      .then((budget) => {
        if (!active || hasTyped.current) return;
        const text = budget === null ? "" : String(budget);
        accountText.current = text;
        setText(text);
        writeLocal(storageKey, text);
      })
      .catch(() => {
        // Keep the phone copy; the next change will try the account again.
      });
    return () => {
      active = false;
    };
  }, [ownerId, storageKey]);

  useEffect(() => {
    const budget = parseBudgetText(budgetText);
    if (!saveChanges || !hasTyped.current || budget === "invalid" || budgetText === accountText.current) return;
    const timer = window.setTimeout(() => {
      saveRestockBudget(ownerId, budget)
        .then(() => {
          accountText.current = budgetText;
          setSaveStatus("saved");
        })
        .catch(() => setSaveStatus("failed"));
    }, BUDGET_SAVE_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [budgetText, ownerId, saveChanges]);

  const setBudgetText = (value: string): void => {
    hasTyped.current = true;
    setSaveStatus("idle");
    setText(value);
    if (saveChanges) writeLocal(storageKey, value);
  };

  return { budgetText, setBudgetText, saveStatus };
}
