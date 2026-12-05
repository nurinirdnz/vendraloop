import { useEffect, useId, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, Clock, MapPin, PackageCheck } from "lucide-react";
import { Card } from "../../components/Card";
import { ConfirmRemove } from "../../components/ConfirmRemove";
import { useIsDemoUser } from "../auth/demoAccount";
import { useLanguage } from "../../i18n/LanguageContext";
import { formatText } from "../../lib/format";
import { deleteMachine, type MachineWithSlots, type SlotRow } from "../../lib/supabase";
import { AddSlotForm } from "./AddSlotForm";
import { EditSlotForm } from "./EditSlotForm";
import { QuickHealthReport } from "./QuickHealthReport";
import { RefillForm } from "./RefillForm";
import { ReportQrCard } from "./ReportQrCard";
import { SlotGrid, changeItemButtonId } from "./SlotGrid";
import { describeStockChecked, getStockAge } from "./stockAge";

/**
 * Page anchor for one machine card, e.g. `machine-<uuid>`. Home's
 * "Needs action today" links to `/machines#machine-<uuid>` to open it.
 */
export function machineAnchorId(machineId: string): string {
  return `machine-${machineId}`;
}

interface MachineListProps {
  ownerId: string;
  machines: MachineWithSlots[];
  /**
   * Called with saved slots of one machine: a new item, a changed item, or new
   * stock after a stock update or refill. Slots not listed stay as they are.
   */
  onSlotsChanged: (machineId: string, slots: SlotRow[]) => void;
  /** Called after an item was removed from a machine. */
  onSlotRemoved: (machineId: string, slotId: string) => void;
  /** Called after a whole machine was removed. */
  onMachineRemoved: (machine: MachineWithSlots) => void;
}

/**
 * One card per machine with "Complete refill", the 30-second stock grid
 * (ending in an "Add item" tile, with "Change" on each item), the 1-tap
 * problem report with customer reports, the QR sticker for customers, plus
 * "Remove this machine" at the bottom.
 */
export function MachineList({
  ownerId,
  machines,
  onSlotsChanged,
  onSlotRemoved,
  onMachineRemoved,
}: MachineListProps) {
  return (
    <ul className="space-y-4">
      {machines.map((machine) => (
        <li
          key={machine.id}
          id={machineAnchorId(machine.id)}
          tabIndex={-1}
          className="scroll-mt-24 rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          <MachineCard
            ownerId={ownerId}
            machine={machine}
            onSlotsChanged={(slots) => onSlotsChanged(machine.id, slots)}
            onSlotRemoved={(slotId) => onSlotRemoved(machine.id, slotId)}
            onMachineRemoved={() => onMachineRemoved(machine)}
          />
        </li>
      ))}
    </ul>
  );
}

interface MachineCardProps {
  ownerId: string;
  machine: MachineWithSlots;
  onSlotsChanged: (slots: SlotRow[]) => void;
  onSlotRemoved: (slotId: string) => void;
  onMachineRemoved: () => void;
}

/** Where keyboard focus goes back to after a form closes. */
type FocusTarget = { kind: "addTile" } | { kind: "element"; id: string };

/**
 * A single machine: name, location, when the stock was last checked, the
 * "Complete refill" panel, stock grid, the "Add item" and "Change item" forms
 * and the problem report. Owns which forms are open, and moves focus back to
 * the button that opened a form when it closes. The check time updates straight
 * away after the owner saves, confirms or refills stock.
 */
function MachineCard({
  ownerId,
  machine,
  onSlotsChanged,
  onSlotRemoved,
  onMachineRemoved,
}: MachineCardProps) {
  const { language, t } = useLanguage();
  const isDemo = useIsDemoUser();
  const [stockCheckedAt, setStockCheckedAt] = useState(machine.stock_checked_at);
  const stockAge = getStockAge(stockCheckedAt);
  const locale = language === "ms" ? "ms-MY" : "en-MY";
  const panelId = useId();
  const tileRef = useRef<HTMLButtonElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [isAddingItem, setIsAddingItem] = useState(false);
  const [isRefilling, setIsRefilling] = useState(false);
  const [editingSlotId, setEditingSlotId] = useState<string | null>(null);
  const [editedMessage, setEditedMessage] = useState("");
  const [returnFocus, setReturnFocus] = useState<FocusTarget | null>(null);
  const refillPanelId = `${panelId}-refill`;
  const refillButtonId = `${panelId}-refill-button`;
  const editPanelId = `${panelId}-edit`;
  const editingSlot = machine.slots.find((slot) => slot.id === editingSlotId) ?? null;

  useEffect(() => {
    if (!returnFocus) return;
    if (returnFocus.kind === "addTile") {
      tileRef.current?.focus();
    } else {
      document.getElementById(returnFocus.id)?.focus();
    }
    setReturnFocus(null);
  }, [returnFocus]);

  /** Saved stock from the grid or a refill: update the check time and the page's slots. */
  const handleStockSaved = (slots: SlotRow[], checkedAtIso: string): void => {
    setStockCheckedAt(checkedAtIso);
    onSlotsChanged(slots);
  };

  const closeRefill = (): void => {
    setIsRefilling(false);
    setReturnFocus({ kind: "element", id: refillButtonId });
  };

  const openChangeItem = (slot: SlotRow): void => {
    setEditedMessage("");
    setEditingSlotId(slot.id);
  };

  const closeChangeItem = (slotId: string): void => {
    setEditingSlotId(null);
    setReturnFocus({ kind: "element", id: changeItemButtonId(slotId) });
  };

  const openAddItem = () => {
    if (isAddingItem) {
      // Already open further down: take the owner back to it.
      headingRef.current?.focus();
      return;
    }
    setIsAddingItem(true);
  };

  const closeAddItem = () => {
    setIsAddingItem(false);
    setReturnFocus({ kind: "addTile" });
  };

  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-lg font-bold leading-tight tracking-tight text-ink">
            {machine.name}
          </h2>
          <p className="mt-1 flex items-center gap-1.5 text-sm text-muted">
            <MapPin className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="break-words">{machine.location_name}</span>
          </p>
        </div>
        <span className="rounded-sm border border-border bg-canvas px-2 py-0.5 text-xs font-medium text-muted">
          {formatText(t.machines.machineCode, { code: machine.machine_code })}
        </span>
      </div>

      {/* How old the stock numbers are; a warning when they may be out of date. */}
      <div aria-live="polite">
        {stockAge?.isStale ? (
          <p className="mt-3 flex items-start gap-2 rounded-md bg-accent-soft p-2.5 text-sm text-ink">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-accent" aria-hidden="true" />
            <span>
              <span className="font-semibold">
                {describeStockChecked(stockCheckedAt, t.stockAge, locale)}.
              </span>{" "}
              {t.stockAge.staleWarning}
            </span>
          </p>
        ) : (
          <p className="mt-2 flex items-center gap-1.5 text-sm text-muted">
            <Clock className="h-4 w-4 shrink-0" aria-hidden="true" />
            {describeStockChecked(stockCheckedAt, t.stockAge, locale)}
          </p>
        )}
      </div>

      {machine.slots.length > 0 && (
        <div className="mt-4">
          <button
            id={refillButtonId}
            type="button"
            onClick={() => setIsRefilling(true)}
            disabled={isRefilling}
            aria-expanded={isRefilling}
            aria-controls={isRefilling ? refillPanelId : undefined}
            className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-md border border-primary/40 bg-surface px-4 py-2 text-sm font-medium text-primary transition-colors duration-150 hover:bg-primary-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60"
          >
            <PackageCheck className="h-4 w-4" aria-hidden="true" />
            {t.refill.open}
          </button>
          {isRefilling && (
            <RefillForm
              ownerId={ownerId}
              machine={machine}
              panelId={refillPanelId}
              onClose={closeRefill}
              onSaved={handleStockSaved}
              onSlotChanged={(slot) => onSlotsChanged([slot])}
            />
          )}
        </div>
      )}

      <div className="mt-5">
        <SlotGrid
          ownerId={ownerId}
          machineId={machine.id}
          slots={machine.slots}
          onSaved={handleStockSaved}
          addItem={{
            onClick: openAddItem,
            isOpen: isAddingItem,
            panelId,
            buttonRef: tileRef,
          }}
          changeItem={{
            onClick: openChangeItem,
            openSlotId: editingSlotId,
            panelId: editPanelId,
          }}
        />
      </div>

      {editingSlot && (
        <EditSlotForm
          key={editingSlot.id}
          slot={editingSlot}
          panelId={editPanelId}
          onClose={() => closeChangeItem(editingSlot.id)}
          onSaved={(saved) => {
            onSlotsChanged([saved]);
            setEditedMessage(formatText(t.editItem.saved, { product: saved.product_name }));
            closeChangeItem(saved.id);
          }}
          onRemoved={(removed) => {
            setEditingSlotId(null);
            setEditedMessage(formatText(t.editItem.removed, { product: removed.product_name }));
            onSlotRemoved(removed.id);
            // The item's button is gone, so focus goes back to the Add item tile.
            setReturnFocus({ kind: "addTile" });
          }}
        />
      )}
      {/* Always mounted so screen readers announce the message when it appears. */}
      <div role="status">
        {editedMessage && (
          <p className="mt-4 flex items-center gap-2 rounded-lg border border-success/25 bg-success-soft p-3 text-sm font-medium text-success">
            <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            {editedMessage}
          </p>
        )}
      </div>

      <AddSlotForm
        ownerId={ownerId}
        machineId={machine.id}
        existingSlots={machine.slots}
        isOpen={isAddingItem}
        panelId={panelId}
        headingRef={headingRef}
        onClose={closeAddItem}
        onAdded={(slot) => onSlotsChanged([slot])}
      />

      <div className="mt-6 border-t border-border pt-5">
        <QuickHealthReport
          ownerId={ownerId}
          machineId={machine.id}
          machine={{
            name: machine.name,
            code: machine.machine_code,
            location: machine.location_name,
          }}
        />
      </div>

      <div className="mt-6 border-t border-border pt-5">
        <ReportQrCard machineId={machine.id} machineName={machine.name} machineCode={machine.machine_code} />
      </div>

      <div className="mt-6 border-t border-border pt-5">
        {isDemo ? (
          <p className="max-w-prose text-sm leading-relaxed text-muted">{t.demoAccount.removeOff}</p>
        ) : (
          <ConfirmRemove
            copy={{
              trigger: t.machines.remove,
              question: formatText(t.machines.removeQuestion, { machine: machine.name }),
              warning: t.machines.removeWarning,
              confirm: t.machines.removeConfirm,
              removing: t.machines.removing,
              keep: t.machines.removeKeep,
              error: t.machines.removeError,
            }}
            onConfirm={async () => {
              await deleteMachine(machine.id);
              onMachineRemoved();
            }}
          />
        )}
      </div>
    </Card>
  );
}
