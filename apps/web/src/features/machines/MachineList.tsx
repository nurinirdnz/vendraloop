import { useEffect, useId, useRef, useState } from "react";
import { AlertTriangle, Clock, MapPin } from "lucide-react";
import { Card } from "../../components/Card";
import { useLanguage } from "../../i18n/LanguageContext";
import { formatText } from "../../lib/format";
import type { MachineWithSlots, SlotRow } from "../../lib/supabase";
import { AddSlotForm } from "./AddSlotForm";
import { QuickHealthReport } from "./QuickHealthReport";
import { SlotGrid } from "./SlotGrid";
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
  /** Called after a new item (slot) is saved on one of the machines. */
  onSlotAdded: (machineId: string, slot: SlotRow) => void;
}

/**
 * One card per machine with the 30-second stock grid (ending in an "Add item"
 * tile for new slots) and the 1-tap problem report.
 */
export function MachineList({ ownerId, machines, onSlotAdded }: MachineListProps) {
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
            onSlotAdded={(slot) => onSlotAdded(machine.id, slot)}
          />
        </li>
      ))}
    </ul>
  );
}

interface MachineCardProps {
  ownerId: string;
  machine: MachineWithSlots;
  onSlotAdded: (slot: SlotRow) => void;
}

/**
 * A single machine: name, location, when the stock was last checked, stock
 * grid, the "Add item" form and the problem report. Owns whether the Add item
 * form is open, and moves focus back to the "Add item" tile when the form closes.
 * The check time updates straight away after the owner saves or confirms stock.
 */
function MachineCard({ ownerId, machine, onSlotAdded }: MachineCardProps) {
  const { language, t } = useLanguage();
  const [stockCheckedAt, setStockCheckedAt] = useState(machine.stock_checked_at);
  const stockAge = getStockAge(stockCheckedAt);
  const locale = language === "ms" ? "ms-MY" : "en-MY";
  const panelId = useId();
  const tileRef = useRef<HTMLButtonElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [isAddingItem, setIsAddingItem] = useState(false);
  const [returnFocus, setReturnFocus] = useState(false);

  useEffect(() => {
    if (returnFocus) {
      tileRef.current?.focus();
      setReturnFocus(false);
    }
  }, [returnFocus]);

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
    setReturnFocus(true);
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

      <div className="mt-5">
        <SlotGrid
          ownerId={ownerId}
          machineId={machine.id}
          slots={machine.slots}
          onStockChecked={setStockCheckedAt}
          addItem={{
            onClick: openAddItem,
            isOpen: isAddingItem,
            panelId,
            buttonRef: tileRef,
          }}
        />
      </div>

      <AddSlotForm
        ownerId={ownerId}
        machineId={machine.id}
        existingSlots={machine.slots}
        isOpen={isAddingItem}
        panelId={panelId}
        headingRef={headingRef}
        onClose={closeAddItem}
        onAdded={onSlotAdded}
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
    </Card>
  );
}
