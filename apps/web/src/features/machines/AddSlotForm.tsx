import { useEffect, useState, type FormEvent, type RefObject } from "react";
import { CheckCircle2 } from "lucide-react";
import { ErrorBanner } from "../../components/ErrorBanner";
import { useLanguage } from "../../i18n/LanguageContext";
import { formatText } from "../../lib/format";
import { DuplicateSlotCodeError, addSlotToMachine, type SlotRow } from "../../lib/supabase";
import {
  SlotFieldset,
  newSlotDraft,
  suggestNextSlotCode,
  toNewSlotInput,
  validateSlots,
  type SlotDraft,
  type SlotFieldErrors,
} from "./slotForm";
import { useIsDemoUser } from "../auth/demoAccount";
import { DemoViewOnlyNote } from "../auth/DemoViewOnlyNote";

interface AddSlotFormProps {
  ownerId: string;
  machineId: string;
  /** Slots already on the machine, used to suggest the next code and block duplicates. */
  existingSlots: SlotRow[];
  /** Whether the form is showing; opened from the "Add item" tile in the stock grid. */
  isOpen: boolean;
  /** Id for the form panel, so the tile can point at it with `aria-controls`. */
  panelId: string;
  /** Lets the parent move focus to the form title when it opens. */
  headingRef: RefObject<HTMLHeadingElement | null>;
  /** Called when the owner cancels, or after a successful save. */
  onClose: () => void;
  /** Called with the saved row so the page can show it in the stock grid straight away. */
  onAdded: (slot: SlotRow) => void;
}

const PRIMARY_BUTTON =
  "inline-flex min-h-11 cursor-pointer items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-white transition-colors duration-150 hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60";
const SECONDARY_BUTTON =
  "inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-md border border-border bg-surface px-4 py-2 text-sm font-medium text-ink transition-colors duration-150 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60";

/**
 * One-slot "Add a new item" form for a machine the owner already has (same
 * checks and below-cost warning as the Add Machine wizard). Saves a new row to
 * Supabase `slots` and shows a short "added" message afterwards.
 */
export function AddSlotForm({
  ownerId,
  machineId,
  existingSlots,
  isOpen,
  panelId,
  headingRef,
  onClose,
  onAdded,
}: AddSlotFormProps) {
  const { t } = useLanguage();
  const isDemo = useIsDemoUser();
  const [slot, setSlot] = useState<SlotDraft | null>(null);
  const [errors, setErrors] = useState<SlotFieldErrors>({});
  const [saveError, setSaveError] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [addedMessage, setAddedMessage] = useState("");

  const existingCodes = existingSlots.map((item) => item.selection_code);

  // Start a fresh draft each time the form opens, with the next free slot code.
  const [wasOpen, setWasOpen] = useState(isOpen);
  if (isOpen !== wasOpen) {
    setWasOpen(isOpen);
    if (isOpen) {
      setSlot(newSlotDraft(suggestNextSlotCode(existingCodes)));
      setErrors({});
      setSaveError("");
      setAddedMessage("");
    } else {
      setSlot(null);
    }
  }

  // Move focus to the form title when it opens so keyboard users land in the form.
  useEffect(() => {
    if (isOpen) headingRef.current?.focus();
  }, [isOpen, headingRef]);

  const handleSave = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (isDemo) return;
    if (!slot) return;
    const slotErrors = validateSlots([slot], t, existingCodes)[slot.key] ?? {};
    setErrors(slotErrors);
    setSaveError("");
    if (Object.keys(slotErrors).length > 0) {
      setSaveError(t.wizard.fixErrors);
      return;
    }

    setIsSaving(true);
    try {
      const saved = await addSlotToMachine(ownerId, machineId, toNewSlotInput(slot));
      onAdded(saved);
      setAddedMessage(
        formatText(t.machines.itemAdded, { name: saved.product_name, code: saved.selection_code }),
      );
      onClose();
    } catch (error) {
      if (error instanceof DuplicateSlotCodeError) {
        setErrors({ selection_code: t.wizard.slotCodeDuplicate });
        setSaveError(t.wizard.fixErrors);
      } else {
        setSaveError(t.machines.addItemError);
      }
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div>
      {/* Always mounted so screen readers announce the message when it appears. */}
      <div role="status">
        {addedMessage && (
          <p className="mt-4 flex items-center gap-2 rounded-lg border border-success/25 bg-success-soft p-3 text-sm font-medium text-success">
            <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            {addedMessage}
          </p>
        )}
      </div>

      {isOpen && slot && (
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
            {t.machines.addItemTitle}
          </h3>
          <p className="mt-1 max-w-prose text-sm leading-relaxed text-muted">
            {t.machines.addItemIntro}
          </p>

          <form onSubmit={(e) => void handleSave(e)} className="mt-3 space-y-4" noValidate>
            {saveError && <ErrorBanner message={saveError} />}
            <SlotFieldset
              idPrefix={`${panelId}-new`}
              legend={t.machines.newItemLegend}
              slot={slot}
              errors={errors}
              onChange={(field, value) =>
                setSlot((current) => current && { ...current, [field]: value })
              }
              t={t}
            />
            <div className="flex flex-wrap gap-3">
              {isDemo ? (
                <DemoViewOnlyNote />
              ) : (
              <button type="submit" disabled={isSaving} className={PRIMARY_BUTTON}>
                {isSaving ? t.machines.savingItem : t.machines.saveItem}
              </button>
              )}
              <button
                type="button"
                onClick={onClose}
                disabled={isSaving}
                className={SECONDARY_BUTTON}
              >
                {t.wizard.cancel}
              </button>
            </div>
          </form>
        </section>
      )}
    </div>
  );
}
