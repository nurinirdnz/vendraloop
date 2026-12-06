import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { AlertTriangle, Box, CheckCircle2, ChevronLeft, Clock, MapPin, PackageCheck, PackageX } from "lucide-react";
import { Card } from "../../components/Card";
import { ConfirmRemove } from "../../components/ConfirmRemove";
import { useIsDemoUser } from "../auth/demoAccount";
import { useLanguage } from "../../i18n/LanguageContext";
import { cn } from "../../lib/cn";
import { formatText } from "../../lib/format";
import { deleteMachine, type MachineWithSlots, type SlotRow } from "../../lib/supabase";
import { AddSlotForm } from "./AddSlotForm";
import { EditSlotForm } from "./EditSlotForm";
import { QuickHealthReport } from "./QuickHealthReport";
import { RefillForm } from "./RefillForm";
import { ReportQrCard } from "./ReportQrCard";
import { SlotGrid, changeItemButtonId } from "./SlotGrid";
import { countStock, sortForGrid, tileCells } from "./machineTile";
import type { SlotStatus } from "./slotStatus";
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
  /** Machine to open first, from a Home link (`#machine-<uuid>`); null opens none. */
  linkedMachineId?: string | null;
}

/** Fill colour of one box in a tile picture; the tile's words say the same with exact numbers. */
const SLOT_FILL: Record<SlotStatus, string> = {
  empty: "bg-red-700",
  low: "bg-accent",
  healthy: "bg-success",
};

/** Machine id from a Home link such as `#machine-<uuid>`, or null. */
export function machineIdFromHash(hash: string): string | null {
  const prefix = `#${machineAnchorId("")}`;
  return hash.startsWith(prefix) ? decodeURIComponent(hash.slice(prefix.length)) : null;
}

/**
 * One tile in the machine grid: a small vending machine picture whose 9 boxes
 * show the share of empty, low and fine items (worst first, same size for 1
 * item or 50), then the name, place, the exact numbers in words and when the
 * stock was last checked. A real button; pressing it opens the full card.
 */
function MachineTile({ machine, isOpen, detailsId, onOpen }: {
  machine: MachineWithSlots;
  isOpen: boolean;
  detailsId: string;
  onOpen: () => void;
}) {
  const { language, t } = useLanguage();
  const locale = language === "ms" ? "ms-MY" : "en-MY";
  const counts = countStock(machine);
  const cells = tileCells(counts);
  const problems = [
    counts.empty > 0 ? formatText(t.machines.tileEmpty, { count: counts.empty }) : "",
    counts.low > 0 ? formatText(t.machines.tileLow, { count: counts.low }) : "",
  ].filter(Boolean);
  const stockLine =
    counts.total === 0 ? { text: t.machines.tileNoItems, tone: "text-muted", Icon: Box }
    : counts.empty > 0 ? { text: problems.join(" · "), tone: "text-red-700", Icon: PackageX }
    : counts.low > 0 ? { text: problems.join(" · "), tone: "text-accent", Icon: AlertTriangle }
    : { text: t.machines.tileOk, tone: "text-success", Icon: CheckCircle2 };
  const itemCount = counts.total === 1 ? t.machines.tileItemsOne : formatText(t.machines.tileItems, { count: counts.total });
  const StockIcon = stockLine.Icon;

  return (
    <button
      type="button"
      onClick={onOpen}
      aria-expanded={isOpen}
      aria-controls={detailsId}
      className={cn(
        "flex h-full w-full min-w-0 cursor-pointer flex-col items-center gap-3 rounded-2xl border bg-surface p-3 text-center sm:p-4 transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
        isOpen ? "border-primary ring-2 ring-primary/30" : "border-border hover:border-slate-300",
      )}
    >
      {/* Little vending machine: glass with 9 boxes showing the stock mix, and the pick-up tray. */}
      <span aria-hidden="true" className="flex h-24 w-20 flex-col gap-1.5 rounded-xl bg-cabinet p-1.5 ring-1 ring-black/5">
        <span className="grid flex-1 grid-cols-3 content-start gap-1 rounded-md bg-white/80 p-1.5">
          {cells.map((status, index) => (
            <span key={index} className={cn("h-3 rounded-sm", status ? SLOT_FILL[status] : "bg-slate-200")} />
          ))}
        </span>
        <span className="h-2.5 rounded-sm bg-slate-400/50" />
      </span>
      <span className="w-full min-w-0 space-y-0.5">
        <span className="block break-words text-sm font-bold leading-tight text-ink">{machine.name}</span>
        <span className="block truncate text-xs text-muted" title={machine.location_name}>
          {machine.location_name}
        </span>
      </span>
      <span className="mt-auto w-full min-w-0 space-y-0.5">
        {counts.total > 0 && <span className="block text-xs text-muted">{itemCount}</span>}
        <span className={cn("flex items-center justify-center gap-1 text-xs font-semibold", stockLine.tone)}>
          <StockIcon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          {stockLine.text}
        </span>
        <span className="block text-xs text-muted">
          {describeStockChecked(machine.stock_checked_at, t.stockAge, locale)}
        </span>
      </span>
    </button>
  );
}

/**
 * Machines as a grid of tiles (little machine picture, name, place, stock in
 * words), those needing attention first (`sortForGrid`). Pressing a tile opens that machine's full card below the grid: stock
 * grid, problems, QR sticker and "Remove this machine". One machine only: its
 * card is shown straight away, without a grid. A Home link
 * (`/machines#machine-<uuid>`) opens that machine.
 *
 * Every card stays mounted and only the open one is shown, so an unsaved
 * stock count survives opening another machine, as it did before the grid.
 */
export function MachineList({
  ownerId,
  machines,
  onSlotsChanged,
  onSlotRemoved,
  onMachineRemoved,
  linkedMachineId = null,
}: MachineListProps) {
  const { t } = useLanguage();
  const detailsId = useId();
  const isSingle = machines.length === 1;
  const [openId, setOpenId] = useState<string | null>(linkedMachineId);

  // A new Home link while on the page opens that machine too.
  useEffect(() => {
    if (linkedMachineId) setOpenId(linkedMachineId);
  }, [linkedMachineId]);

  const shownId = isSingle ? machines[0].id : machines.some((machine) => machine.id === openId) ? openId : null;

  const openMachine = (machineId: string): void => {
    setOpenId(machineId);
    // Wait for the card to show, bring its top (name and tabs) into view, then move focus to it.
    requestAnimationFrame(() => {
      const card = document.getElementById(machineAnchorId(machineId));
      card?.scrollIntoView?.({ block: "start" });
      card?.focus({ preventScroll: true });
    });
  };

  const backToGrid = (machineId: string): void => {
    const tile = document.getElementById(`${detailsId}-tile-${machineId}`);
    tile?.scrollIntoView?.({ block: "center" });
    tile?.focus({ preventScroll: true });
  };

  return (
    <div className="space-y-5">
      {!isSingle && (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4" aria-label={t.machines.gridLabel}>
          {sortForGrid(machines).map((machine) => (
            <li key={machine.id} id={`${detailsId}-tile-${machine.id}`} tabIndex={-1} className="min-w-0 rounded-2xl">
              <MachineTile
                machine={machine}
                isOpen={machine.id === shownId}
                detailsId={detailsId}
                onOpen={() => openMachine(machine.id)}
              />
            </li>
          ))}
        </ul>
      )}

      {!isSingle && shownId === null && (
        <p className="text-sm text-muted">{t.machines.pickMachine}</p>
      )}

      <div id={detailsId}>
        {machines.map((machine) => (
          <div
            key={machine.id}
            id={machineAnchorId(machine.id)}
            tabIndex={-1}
            hidden={machine.id !== shownId}
            className="scroll-mt-24 space-y-3 rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            {!isSingle && (
              <button
                type="button"
                onClick={() => backToGrid(machine.id)}
                className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-md text-sm font-medium text-primary underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
              >
                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                {t.machines.allMachines}
              </button>
            )}
            <MachineCard
              ownerId={ownerId}
              machine={machine}
              onSlotsChanged={(slots) => onSlotsChanged(machine.id, slots)}
              onSlotRemoved={(slotId) => onSlotRemoved(machine.id, slotId)}
              onMachineRemoved={() => onMachineRemoved(machine)}
            />
          </div>
        ))}
      </div>
    </div>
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
type MachineTab = "stock" | "problems" | "qr";
const MACHINE_TABS: MachineTab[] = ["stock", "problems", "qr"];

/**
 * Tabs inside one machine card: Stock, Problems (with the number of open
 * problems plus new customer reports) and QR sticker. Arrow keys, Home and
 * End move between tabs, as the ARIA tabs pattern expects.
 */
function MachineTabs({
  idPrefix,
  active,
  problemCount,
  onSelect,
}: {
  idPrefix: string;
  active: MachineTab;
  problemCount: number;
  onSelect: (tab: MachineTab) => void;
}) {
  const { t } = useLanguage();
  const labels: Record<MachineTab, string> = {
    stock: t.machines.tabStock,
    problems: t.machines.tabProblems,
    qr: t.machines.tabQr,
  };

  const moveTo = (tab: MachineTab): void => {
    onSelect(tab);
    document.getElementById(`${idPrefix}-tab-${tab}`)?.focus();
  };

  const handleKey = (event: KeyboardEvent<HTMLButtonElement>, index: number): void => {
    const last = MACHINE_TABS.length - 1;
    const next =
      event.key === "ArrowRight" ? (index === last ? 0 : index + 1)
      : event.key === "ArrowLeft" ? (index === 0 ? last : index - 1)
      : event.key === "Home" ? 0
      : event.key === "End" ? last
      : null;
    if (next === null) return;
    event.preventDefault();
    moveTo(MACHINE_TABS[next]);
  };

  return (
    <div role="tablist" aria-label={t.machines.tabsLabel} className="mt-4 flex gap-1 overflow-x-auto overflow-y-hidden border-b border-border">
      {MACHINE_TABS.map((tab, index) => {
        const isActive = tab === active;
        return (
          <button
            key={tab}
            id={`${idPrefix}-tab-${tab}`}
            type="button"
            role="tab"
            aria-selected={isActive}
            aria-controls={`${idPrefix}-panel-${tab}`}
            tabIndex={isActive ? 0 : -1}
            onClick={() => onSelect(tab)}
            onKeyDown={(event) => handleKey(event, index)}
            className={cn(
              "-mb-px inline-flex min-h-11 shrink-0 cursor-pointer items-center gap-2 border-b-2 px-3 py-2 text-sm font-semibold transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
              isActive ? "border-primary text-primary" : "border-transparent text-muted hover:text-ink",
            )}
          >
            {labels[tab]}
            {tab === "problems" && problemCount > 0 && (
              <span className="rounded-full bg-accent-soft px-2 py-0.5 text-xs font-bold tabular-nums text-accent">
                <span className="sr-only">: </span>
                {problemCount}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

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
  const [activeTab, setActiveTab] = useState<MachineTab>("stock");
  const [problemCount, setProblemCount] = useState(0);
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

      <MachineTabs
        idPrefix={panelId}
        active={activeTab}
        problemCount={problemCount}
        onSelect={setActiveTab}
      />

      <div
        role="tabpanel"
        id={`${panelId}-panel-stock`}
        aria-labelledby={`${panelId}-tab-stock`}
        hidden={activeTab !== "stock"}
      >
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
      </div>

      {/* Every panel stays mounted (only hidden), so an unsaved stock count survives a tab
          switch and the Problems count is known before the tab is opened. */}
      <div
        role="tabpanel"
        id={`${panelId}-panel-problems`}
        aria-labelledby={`${panelId}-tab-problems`}
        hidden={activeTab !== "problems"}
        className="mt-4"
      >
        <QuickHealthReport
          ownerId={ownerId}
          machineId={machine.id}
          machine={{
            name: machine.name,
            code: machine.machine_code,
            location: machine.location_name,
          }}
          onCountChange={setProblemCount}
        />
      </div>

      <div
        role="tabpanel"
        id={`${panelId}-panel-qr`}
        aria-labelledby={`${panelId}-tab-qr`}
        hidden={activeTab !== "qr"}
        className="mt-4"
      >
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
