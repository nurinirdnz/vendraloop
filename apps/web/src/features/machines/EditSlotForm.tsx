import { useEffect, useRef, useState, type FormEvent } from "react";
import { ConfirmRemove } from "../../components/ConfirmRemove";
import { ErrorBanner } from "../../components/ErrorBanner";
import { useIsDemoUser } from "../auth/demoAccount";
import { useLanguage } from "../../i18n/LanguageContext";
import { formatText } from "../../lib/format";
import { deleteSlot, updateSlotDetails, type SlotRow } from "../../lib/supabase";
import {
  SlotFieldset,
  slotDraftFromRow,
  validateSlots,
  type SlotDraft,
  type SlotFieldErrors,
} from "./slotForm";
import { DemoViewOnlyNote } from "../auth/DemoViewOnlyNote";

interface EditSlotFormProps {
  slot: SlotRow;
  /** Id for the form panel, so the item's "Change" button can point at it. */
  panelId: string;
  /** Called when the owner cancels. */
  onClose: () => void;
  /** Called with the saved row after a successful save. */
  onSaved: (slot: SlotRow) => void;
  /** Called after the item was removed from the machine. */
  onRemoved: (slot: SlotRow) => void;
}

const PRIMARY_BUTTON =
  "inline-flex min-h-11 cursor-pointer items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-white transition-colors duration-150 hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60";
const SECONDARY_BUTTON =
  "inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-md border border-border bg-surface px-4 py-2 text-sm font-medium text-ink transition-colors duration-150 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60";

/**
 * "Change item" form for one saved slot: name, type, how many fit (capacity)
 * and prices, with the same checks and below-cost warning as Add item. The
 * slot code, stock and past sales stay the same. Capacity can't go below the
 * stock in the slot now (the database refuses that too). Focus moves to the
 * form title when it opens. "Remove this item" (asked twice) deletes the slot;
 * its past sales stay in the machine's records.
 */
export function EditSlotForm({ slot, panelId, onClose, onSaved, onRemoved }: EditSlotFormProps) {
  const { t } = useLanguage();
  const copy = t.editItem;
  const isDemo = useIsDemoUser();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [draft, setDraft] = useState<SlotDraft>(() => slotDraftFromRow(slot));
  const [errors, setErrors] = useState<SlotFieldErrors>({});
  const [saveError, setSaveError] = useState("");
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  /** Same checks as Add item; a capacity below today's stock is explained in plain words. */
  const check = (current: SlotDraft): SlotFieldErrors => {
    const { current_stock: stockError, ...rest } = validateSlots([current], t)[current.key] ?? {};
    if (stockError && !rest.capacity) {
      rest.capacity = formatText(copy.capacityBelowStock, { stock: slot.current_stock });
    }
    return rest;
  };

  const handleSave = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (isDemo) return;
    const fieldErrors = check(draft);
    setErrors(fieldErrors);
    setSaveError("");
    if (Object.keys(fieldErrors).length > 0) {
      setSaveError(t.wizard.fixErrors);
      return;
    }
    setIsSaving(true);
    try {
      const saved = await updateSlotDetails(slot.id, {
        product_name: draft.product_name,
        category: draft.category,
        capacity: Number(draft.capacity.trim()),
        wholesale_cost_rm: Number(draft.wholesale_cost_rm.trim()),
        retail_price_rm: Number(draft.retail_price_rm.trim()),
      });
      onSaved(saved);
    } catch {
      setSaveError(copy.saveError);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <section
      id={panelId}
      aria-labelledby={`${panelId}-title`}
      className="mt-4 rounded-2xl border border-primary/25 bg-primary-soft/60 p-4"
    >
      <h3
        id={`${panelId}-title`}
        ref={headingRef}
        tabIndex={-1}
        className="text-base font-bold text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
      >
        {formatText(copy.title, { product: slot.product_name })}
      </h3>
      <p className="mt-1 max-w-prose text-sm leading-relaxed text-muted">{copy.intro}</p>
      <p className="mt-1 max-w-prose text-xs leading-relaxed text-muted">{copy.newProductHint}</p>

      <form onSubmit={(e) => void handleSave(e)} className="mt-3 space-y-4" noValidate>
        {saveError && <ErrorBanner message={saveError} />}
        <SlotFieldset
          idPrefix={`${panelId}-edit`}
          legend={`${t.wizard.slotCodeLabel}: ${slot.selection_code}`}
          slot={draft}
          errors={errors}
          onChange={(field, value) => setDraft((current) => ({ ...current, [field]: value }))}
          t={t}
          mode="edit"
        />
        <div className="flex flex-wrap gap-3">
          {isDemo ? (
            <DemoViewOnlyNote />
          ) : (
          <button type="submit" disabled={isSaving} className={PRIMARY_BUTTON}>
            {isSaving ? copy.saving : copy.save}
          </button>
          )}
          <button type="button" onClick={onClose} disabled={isSaving} className={SECONDARY_BUTTON}>
            {copy.cancel}
          </button>
        </div>
      </form>

      <div className="mt-5 border-t border-primary/15 pt-4">
        {isDemo ? (
          <p className="max-w-prose text-sm leading-relaxed text-muted">{t.demoAccount.removeOff}</p>
        ) : (
          <ConfirmRemove
            disabled={isSaving}
            copy={{
              trigger: copy.remove,
              question: formatText(copy.removeQuestion, { product: slot.product_name }),
              warning: copy.removeWarning,
              confirm: copy.removeConfirm,
              removing: copy.removing,
              keep: copy.removeKeep,
              error: copy.removeError,
            }}
            onConfirm={async () => {
              await deleteSlot(slot.id);
              onRemoved(slot);
            }}
          />
        )}
      </div>
    </section>
  );
}
