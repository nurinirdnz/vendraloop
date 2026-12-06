import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Card } from "../../components/Card";
import { ErrorBanner } from "../../components/ErrorBanner";
import { useLanguage } from "../../i18n/LanguageContext";
import type { TranslationDictionary } from "../../i18n/en";
import { formatText } from "../../lib/format";
import type { LatLng } from "../../lib/geocode";
import { createMachineWithSlots, type NewMachineInput } from "../../lib/supabase";
import { LocationPicker } from "./LocationPicker";
import {
  SlotFieldset,
  TextField,
  newSlotDraft,
  suggestNextSlotCode,
  toNewSlotInput,
  validateSlots,
  type SlotDraft,
  type SlotErrors,
} from "./slotForm";
import { useIsDemoUser } from "../auth/demoAccount";
import { DemoViewOnlyNote } from "../auth/DemoViewOnlyNote";

/** Fewest starter slots in the wizard (slots). */
const MIN_SLOTS = 3;
/**
 * Most starter slots in the wizard (slots). Enough for the items an owner sells
 * most, while staying quick on a phone; the rest are added later with "Add item".
 */
const MAX_SLOTS = 12;

interface DetailErrors {
  name?: string;
  location?: string;
}

/** Starter slot codes for a brand-new machine: A1, A2, A3... */
function newSlot(index: number): SlotDraft {
  return newSlotDraft(`A${index + 1}`);
}

function validateDetails(name: string, location: string, t: TranslationDictionary): DetailErrors {
  const errors: DetailErrors = {};
  if (!name.trim()) errors.name = t.wizard.nameError;
  if (!location.trim()) errors.location = t.wizard.locationError;
  return errors;
}

/**
 * After a failed Next/Save, scrolls to the first wrong field in `form` and puts
 * the cursor there. Falls back to the error banner. Respects reduced motion.
 */
function focusFirstError(form: HTMLFormElement): void {
  requestAnimationFrame(() => {
    const field = form.querySelector<HTMLElement>('[aria-invalid="true"]');
    const target =
      field ?? form.closest("section, div")?.querySelector<HTMLElement>('[role="alert"]');
    if (!target) return;
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    target.scrollIntoView?.({ behavior: reduce ? "auto" : "smooth", block: "center" });
    if (field) field.focus({ preventScroll: true });
  });
}

interface AddMachineWizardProps {
  ownerId: string;
  existingMachineCount: number;
  onSaved: () => void;
  onCancel?: () => void;
}

/**
 * Two-step "Add your first machine" wizard: machine details (with an optional
 * map pin, found by searching the typed location and fine-tuned by tapping or
 * dragging), then 3–12 starter
 * slots with capacity, stock and RM prices. New slots get the next free code
 * (A4 after A3, 104 after 103). Saves to Supabase `machines` + `slots`.
 */
export function AddMachineWizard({
  ownerId,
  existingMachineCount,
  onSaved,
  onCancel,
}: AddMachineWizardProps) {
  const { t } = useLanguage();
  const isDemo = useIsDemoUser();
  const baseId = useId();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const hasMounted = useRef(false);

  const [step, setStep] = useState<1 | 2>(1);
  const [name, setName] = useState("");
  const [location, setLocation] = useState("");
  const [pin, setPin] = useState<LatLng | null>(null);
  const [slots, setSlots] = useState<SlotDraft[]>(() =>
    Array.from({ length: MIN_SLOTS }, (_, index) => newSlot(index)),
  );
  const [detailErrors, setDetailErrors] = useState<DetailErrors>({});
  const [slotErrors, setSlotErrors] = useState<SlotErrors>({});
  const [showFixErrors, setShowFixErrors] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [isSaving, setIsSaving] = useState(false);

  // Move keyboard / screen-reader focus to the heading when the step changes.
  useEffect(() => {
    if (hasMounted.current) {
      headingRef.current?.focus();
    }
    hasMounted.current = true;
  }, [step]);

  const updateSlot = (key: string, field: keyof SlotDraft, value: string) => {
    setSlots((current) =>
      current.map((slot) => (slot.key === key ? { ...slot, [field]: value } : slot)),
    );
  };

  const handleNext = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const errors = validateDetails(name, location, t);
    setDetailErrors(errors);
    if (errors.name || errors.location) {
      setShowFixErrors(true);
      focusFirstError(form);
      return;
    }
    setShowFixErrors(false);
    setStep(2);
  };

  const handleSave = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
<<<<<<< HEAD
    const form = event.currentTarget;
=======
    if (isDemo) return;
>>>>>>> origin/main
    const errors = validateSlots(slots, t);
    setSlotErrors(errors);
    setSaveError("");
    if (Object.keys(errors).length > 0) {
      setShowFixErrors(true);
      focusFirstError(form);
      return;
    }
    setShowFixErrors(false);

    const input: NewMachineInput = {
      name,
      location_name: location,
      lat: pin?.lat ?? null,
      lng: pin?.lng ?? null,
      slots: slots.map(toNewSlotInput),
    };

    setIsSaving(true);
    try {
      await createMachineWithSlots(ownerId, input, existingMachineCount);
      onSaved();
    } catch {
      setSaveError(t.wizard.saveError);
    } finally {
      setIsSaving(false);
    }
  };

  const primaryButton =
    "inline-flex min-h-11 cursor-pointer items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-white transition-colors duration-150 hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60";
  const secondaryButton =
    "inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-md border border-border bg-surface px-4 py-2 text-sm font-medium text-ink transition-colors duration-150 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60";

  return (
    <Card>
      <p className="text-xs font-medium text-primary">
        {formatText(t.wizard.stepLabel, { current: step })}
      </p>
      <h2
        ref={headingRef}
        tabIndex={-1}
        className="mt-1 text-lg font-bold leading-tight tracking-tight text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
      >
        {existingMachineCount === 0 ? t.wizard.title : t.wizard.titleAnother}
        <span className="text-muted"> · {step === 1 ? t.wizard.step1Title : t.wizard.step2Title}</span>
      </h2>
      <p className="mt-1.5 max-w-prose text-sm leading-relaxed text-muted">{t.wizard.intro}</p>

      <div className="mt-4 space-y-3">
        {showFixErrors && <ErrorBanner message={t.wizard.fixErrors} />}
        {saveError && <ErrorBanner message={saveError} />}
      </div>

      {step === 1 ? (
        <form onSubmit={handleNext} className="mt-4 space-y-4" noValidate>
          <TextField
            id={`${baseId}-name`}
            label={t.wizard.nameLabel}
            help={t.wizard.nameHelp}
            value={name}
            onChange={setName}
            error={detailErrors.name}
          />
          <TextField
            id={`${baseId}-location`}
            label={t.wizard.locationLabel}
            help={t.wizard.locationHelp}
            value={location}
            onChange={setLocation}
            error={detailErrors.location}
          />
          <fieldset className="space-y-2 rounded-lg border border-border p-3">
            <legend className="px-1 text-sm font-semibold">{t.location.wizardLegend}</legend>
            <p className="max-w-prose text-sm text-muted">{t.location.wizardHelp}</p>
            <LocationPicker
              idPrefix={`${baseId}-pin`}
              suggestedQuery={location}
              value={pin}
              onChange={setPin}
            />
          </fieldset>
          <div className="flex flex-wrap gap-3 pt-1">
            <button type="submit" className={primaryButton}>
              {t.wizard.next}
            </button>
            {onCancel && (
              <button type="button" onClick={onCancel} className={secondaryButton}>
                {t.wizard.cancel}
              </button>
            )}
          </div>
        </form>
      ) : (
        <form onSubmit={(e) => void handleSave(e)} className="mt-4 space-y-4" noValidate>
          {slots.map((slot, index) => (
            <SlotFieldset
              key={slot.key}
              idPrefix={`${baseId}-${slot.key}`}
              legend={formatText(t.wizard.slotLegend, { n: index + 1 })}
              slot={slot}
              errors={slotErrors[slot.key] ?? {}}
              onChange={(field, value) => updateSlot(slot.key, field, value)}
              t={t}
              corner={
                slots.length > MIN_SLOTS && (
                  <button
                    type="button"
                    onClick={() =>
                      setSlots((current) => current.filter((item) => item.key !== slot.key))
                    }
                    aria-label={formatText(t.wizard.removeSlot, { n: index + 1 })}
                    className="absolute right-2 top-2 inline-flex h-11 w-11 cursor-pointer items-center justify-center rounded-md text-muted hover:bg-red-50 hover:text-red-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </button>
                )
              }
            />
          ))}

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() =>
                setSlots((current) => [
                  ...current,
                  newSlotDraft(suggestNextSlotCode(current.map((slot) => slot.selection_code))),
                ])
              }
              disabled={slots.length >= MAX_SLOTS}
              className={secondaryButton}
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              {t.wizard.addSlot}
            </button>
            <p className="text-xs text-muted">{t.wizard.slotLimit}</p>
          </div>

          <div className="flex flex-wrap gap-3 border-t border-border pt-4">
            {isDemo ? (
              <DemoViewOnlyNote />
            ) : (
            <button type="submit" disabled={isSaving} className={primaryButton}>
              {isSaving ? t.wizard.saving : t.wizard.save}
            </button>
            )}
            <button
              type="button"
              onClick={() => {
                setShowFixErrors(false);
                setStep(1);
              }}
              disabled={isSaving}
              className={secondaryButton}
            >
              {t.wizard.back}
            </button>
            {onCancel && (
              <button
                type="button"
                onClick={onCancel}
                disabled={isSaving}
                className={secondaryButton}
              >
                {t.wizard.cancel}
              </button>
            )}
          </div>
        </form>
      )}
    </Card>
  );
}