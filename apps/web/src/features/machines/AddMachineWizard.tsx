import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Card } from "../../components/Card";
import { ErrorBanner } from "../../components/ErrorBanner";
import { useLanguage } from "../../i18n/LanguageContext";
import type { TranslationDictionary } from "../../i18n/en";
import { cn } from "../../lib/cn";
import { formatText } from "../../lib/format";
import {
  SLOT_CATEGORIES,
  SLOT_LIMITS,
  createMachineWithSlots,
  type NewMachineInput,
  type SlotCategory,
} from "../../lib/supabase";

const MIN_SLOTS = 3;
const MAX_SLOTS = 6;

interface SlotDraft {
  key: string;
  selection_code: string;
  product_name: string;
  category: SlotCategory;
  capacity: string;
  current_stock: string;
  wholesale_cost_rm: string;
  retail_price_rm: string;
}

type SlotField = Exclude<keyof SlotDraft, "key" | "category">;
type SlotErrors = Record<string, Partial<Record<SlotField, string>>>;

interface DetailErrors {
  name?: string;
  location?: string;
}

let slotKeyCounter = 0;
function newSlot(index: number): SlotDraft {
  slotKeyCounter += 1;
  return {
    key: `slot-${slotKeyCounter}`,
    selection_code: `A${index + 1}`,
    product_name: "",
    category: "chilled_beverage",
    capacity: "10",
    current_stock: "",
    wholesale_cost_rm: "",
    retail_price_rm: "",
  };
}

/** Parses a whole number, or returns null for blank / decimal / invalid input. */
function parseWhole(value: string): number | null {
  const trimmed = value.trim();
  if (!/^\d+$/.test(trimmed)) {
    return null;
  }
  return Number(trimmed);
}

/** Parses an RM amount with at most 2 decimal places, or returns null. */
function parseMoney(value: string): number | null {
  const trimmed = value.trim();
  if (!/^\d+(\.\d{1,2})?$/.test(trimmed)) {
    return null;
  }
  const amount = Number(trimmed);
  return amount <= SLOT_LIMITS.maxPriceRm ? amount : null;
}

function validateDetails(name: string, location: string, t: TranslationDictionary): DetailErrors {
  const errors: DetailErrors = {};
  if (!name.trim()) errors.name = t.wizard.nameError;
  if (!location.trim()) errors.location = t.wizard.locationError;
  return errors;
}

/** Validates every slot against the same limits as the database CHECK constraints. */
function validateSlots(slots: SlotDraft[], t: TranslationDictionary): SlotErrors {
  const errors: SlotErrors = {};
  const codeCounts = new Map<string, number>();
  for (const slot of slots) {
    const code = slot.selection_code.trim().toUpperCase();
    if (code) codeCounts.set(code, (codeCounts.get(code) ?? 0) + 1);
  }

  for (const slot of slots) {
    const slotErrors: Partial<Record<SlotField, string>> = {};
    const code = slot.selection_code.trim().toUpperCase();
    if (!/^[A-Z0-9-]{1,10}$/.test(code)) {
      slotErrors.selection_code = t.wizard.slotCodeError;
    } else if ((codeCounts.get(code) ?? 0) > 1) {
      slotErrors.selection_code = t.wizard.slotCodeDuplicate;
    }
    if (!slot.product_name.trim()) {
      slotErrors.product_name = t.wizard.productError;
    }
    const capacity = parseWhole(slot.capacity);
    const capacityOk =
      capacity !== null &&
      capacity >= SLOT_LIMITS.minCapacity &&
      capacity <= SLOT_LIMITS.maxCapacity;
    if (!capacityOk) {
      slotErrors.capacity = t.wizard.capacityError;
    }
    const stock = parseWhole(slot.current_stock);
    if (stock === null || (capacityOk && capacity !== null && stock > capacity)) {
      slotErrors.current_stock = t.wizard.stockError;
    }
    if (parseMoney(slot.wholesale_cost_rm) === null) {
      slotErrors.wholesale_cost_rm = t.wizard.costError;
    }
    const price = parseMoney(slot.retail_price_rm);
    if (price === null || price <= 0) {
      slotErrors.retail_price_rm = t.wizard.priceError;
    }
    if (Object.keys(slotErrors).length > 0) {
      errors[slot.key] = slotErrors;
    }
  }
  return errors;
}

const INPUT_CLASS =
  "mt-1.5 w-full rounded-md border bg-surface px-3 py-2.5 text-base text-ink sm:text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";

interface TextFieldProps {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  error?: string;
  help?: string;
  inputMode?: "text" | "numeric" | "decimal";
  autoComplete?: string;
  className?: string;
}

function TextField({
  id,
  label,
  value,
  onChange,
  error,
  help,
  inputMode = "text",
  autoComplete = "off",
  className,
}: TextFieldProps) {
  const helpId = `${id}-help`;
  const errorId = `${id}-error`;
  const describedBy = [help ? helpId : "", error ? errorId : ""].filter(Boolean).join(" ");

  return (
    <div className={className}>
      <label htmlFor={id} className="block text-sm font-medium text-ink">
        {label}
      </label>
      <input
        id={id}
        type="text"
        inputMode={inputMode}
        autoComplete={autoComplete}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={Boolean(error)}
        aria-describedby={describedBy || undefined}
        className={cn(INPUT_CLASS, error ? "border-red-700" : "border-border")}
      />
      {help && (
        <p id={helpId} className="mt-1.5 text-xs text-muted">
          {help}
        </p>
      )}
      {error && (
        <p id={errorId} className="mt-1.5 text-xs font-medium text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}

interface AddMachineWizardProps {
  ownerId: string;
  existingMachineCount: number;
  onSaved: () => void;
  onCancel?: () => void;
}

/**
 * Two-step "Add your first machine" wizard: machine details, then 3–6 starter
 * slots with capacity, stock and RM prices. Saves to Supabase `machines` + `slots`.
 */
export function AddMachineWizard({
  ownerId,
  existingMachineCount,
  onSaved,
  onCancel,
}: AddMachineWizardProps) {
  const { t } = useLanguage();
  const baseId = useId();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const hasMounted = useRef(false);

  const [step, setStep] = useState<1 | 2>(1);
  const [name, setName] = useState("");
  const [location, setLocation] = useState("");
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
    const errors = validateDetails(name, location, t);
    setDetailErrors(errors);
    if (errors.name || errors.location) {
      setShowFixErrors(true);
      return;
    }
    setShowFixErrors(false);
    setStep(2);
  };

  const handleSave = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    const errors = validateSlots(slots, t);
    setSlotErrors(errors);
    setSaveError("");
    if (Object.keys(errors).length > 0) {
      setShowFixErrors(true);
      return;
    }
    setShowFixErrors(false);

    const input: NewMachineInput = {
      name,
      location_name: location,
      slots: slots.map((slot) => ({
        selection_code: slot.selection_code,
        product_name: slot.product_name,
        category: slot.category,
        capacity: Number(slot.capacity.trim()),
        current_stock: Number(slot.current_stock.trim()),
        wholesale_cost_rm: Number(slot.wholesale_cost_rm.trim()),
        retail_price_rm: Number(slot.retail_price_rm.trim()),
      })),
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

  const categoryLabels: Record<SlotCategory, string> = {
    chilled_beverage: t.wizard.categoryChilled,
    coffee_tea: t.wizard.categoryCoffee,
    ambient_snack: t.wizard.categorySnack,
    fresh_chilled: t.wizard.categoryFresh,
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
          {slots.map((slot, index) => {
            const errors = slotErrors[slot.key] ?? {};
            const fieldId = (field: string) => `${baseId}-${slot.key}-${field}`;
            return (
              <fieldset
                key={slot.key}
                className="relative rounded-lg border border-border bg-canvas p-4"
              >
                <legend className="px-1 text-sm font-bold text-ink">
                  {formatText(t.wizard.slotLegend, { n: index + 1 })}
                </legend>
                {slots.length > MIN_SLOTS && (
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
                )}

                <div className="grid grid-cols-2 gap-3">
                  <TextField
                    id={fieldId("code")}
                    label={t.wizard.slotCodeLabel}
                    value={slot.selection_code}
                    onChange={(value) => updateSlot(slot.key, "selection_code", value)}
                    error={errors.selection_code}
                  />
                  <div>
                    <label
                      htmlFor={fieldId("category")}
                      className="block text-sm font-medium text-ink"
                    >
                      {t.wizard.categoryLabel}
                    </label>
                    <select
                      id={fieldId("category")}
                      value={slot.category}
                      onChange={(e) => updateSlot(slot.key, "category", e.target.value)}
                      className={cn(INPUT_CLASS, "border-border")}
                    >
                      {SLOT_CATEGORIES.map((category) => (
                        <option key={category} value={category}>
                          {categoryLabels[category]}
                        </option>
                      ))}
                    </select>
                  </div>
                  <TextField
                    id={fieldId("product")}
                    label={t.wizard.productLabel}
                    value={slot.product_name}
                    onChange={(value) => updateSlot(slot.key, "product_name", value)}
                    error={errors.product_name}
                    className="col-span-2"
                  />
                  <TextField
                    id={fieldId("capacity")}
                    label={t.wizard.capacityLabel}
                    inputMode="numeric"
                    value={slot.capacity}
                    onChange={(value) => updateSlot(slot.key, "capacity", value)}
                    error={errors.capacity}
                  />
                  <TextField
                    id={fieldId("stock")}
                    label={t.wizard.stockLabel}
                    inputMode="numeric"
                    value={slot.current_stock}
                    onChange={(value) => updateSlot(slot.key, "current_stock", value)}
                    error={errors.current_stock}
                  />
                  <TextField
                    id={fieldId("cost")}
                    label={t.wizard.costLabel}
                    inputMode="decimal"
                    value={slot.wholesale_cost_rm}
                    onChange={(value) => updateSlot(slot.key, "wholesale_cost_rm", value)}
                    error={errors.wholesale_cost_rm}
                  />
                  <TextField
                    id={fieldId("price")}
                    label={t.wizard.priceLabel}
                    inputMode="decimal"
                    value={slot.retail_price_rm}
                    onChange={(value) => updateSlot(slot.key, "retail_price_rm", value)}
                    error={errors.retail_price_rm}
                  />
                </div>
              </fieldset>
            );
          })}

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => setSlots((current) => [...current, newSlot(current.length)])}
              disabled={slots.length >= MAX_SLOTS}
              className={secondaryButton}
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              {t.wizard.addSlot}
            </button>
            <p className="text-xs text-muted">{t.wizard.slotLimit}</p>
          </div>

          <div className="flex flex-wrap gap-3 border-t border-border pt-4">
            <button type="submit" disabled={isSaving} className={primaryButton}>
              {isSaving ? t.wizard.saving : t.wizard.save}
            </button>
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
