import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NotificationSettings } from "../features/notifications/NotificationSettings";
import { PRIVACY_VERSION, TERMS_VERSION, TRAINING_VERSION } from "../features/legal/documents";
import { LanguageProvider, useLanguage } from "../i18n/LanguageContext";
import { getReportLinkOrigin, PRODUCTION_APP_URL } from "../lib/customerReports";
import type { NotificationRow } from "../lib/notifications";
import { vapidKeyToBytes } from "../lib/push";
import { AppRoutes } from "../routes/AppRoutes";

const OWNER_ID = "owner-a";
const DEMO_EMAIL = "demo@vendraloop.test";

type Op = { name: string; args: unknown[] };
type Result = { data?: unknown; error: { message: string } | null; count?: number | null };

const mocks = vi.hoisted(() => ({
  session: null as unknown,
  query: vi.fn(),
  rpc: vi.fn(),
  realtimeHandler: null as null | (() => void),
  statusHandler: null as null | ((status: string) => void),
  removeChannel: vi.fn(),
  channelCount: 0,
}));

/** Supabase query builder stand-in: chains every call; awaiting it asks `mocks.query(table, ops)`. */
function makeQuery(table: string): Record<string, unknown> {
  const ops: Op[] = [];
  const builder: Record<string, unknown> = {};
  for (const name of ["select", "eq", "order", "range", "returns", "update", "delete", "upsert", "maybeSingle"]) {
    builder[name] = (...args: unknown[]) => {
      ops.push({ name, args });
      return builder;
    };
  }
  builder.then = (resolve: (value: Result) => unknown, reject: (reason: unknown) => unknown) =>
    Promise.resolve()
      .then(() => mocks.query(table, ops) as Result)
      .then(resolve, reject);
  return builder;
}

vi.mock("../lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/api")>();
  return { ...actual, wakeServer: () => undefined };
});

vi.mock("../lib/supabase", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/supabase")>();
  const channel = {
    on: (_type: string, _filter: unknown, handler: () => void) => {
      mocks.realtimeHandler = handler;
      return channel;
    },
    subscribe: (callback: (status: string) => void) => {
      mocks.statusHandler = callback;
      callback("SUBSCRIBED");
      return channel;
    },
  };
  return {
    ...actual,
    getSupabaseClient: () => ({
      rpc: mocks.rpc,
      from: (table: string) => makeQuery(table),
      channel: () => {
        mocks.channelCount += 1;
        return channel;
      },
      removeChannel: mocks.removeChannel,
      auth: {
        getSession: () => Promise.resolve({ data: { session: mocks.session } }),
        onAuthStateChange: (callback: (event: string, value: unknown) => void) => {
          callback("INITIAL_SESSION", mocks.session);
          return { data: { subscription: { unsubscribe: () => undefined } } };
        },
      },
    }),
  };
});

function alert(overrides: Partial<NotificationRow> = {}): NotificationRow {
  return {
    id: "n1",
    type: "out_of_stock",
    severity: "critical",
    title_en: "Sold out: Milo Can",
    title_ms: "Habis dijual: Milo Can",
    body_en: "UiTM Library, slot A1: 0 of 10 left.",
    body_ms: "UiTM Library, slot A1: tinggal 0 daripada 10.",
    action_url: "/machines#machine-m1",
    machine_id: "m1",
    metadata: { machine_name: "UiTM Library" },
    is_read: false,
    resolved_at: null,
    created_at: new Date(Date.now() - 5 * 60_000).toISOString(),
    ...overrides,
  };
}

/** Current database state the mock answers from. */
let unread = 0;
let rows: NotificationRow[] = [];
let failList = false;

function answer(table: string, ops: Op[]): Result {
  if (table === "notifications") {
    const select = ops.find((op) => op.name === "select");
    if (select && (select.args[1] as { head?: boolean } | undefined)?.head) {
      return { data: null, count: unread, error: null };
    }
    if (ops.some((op) => op.name === "update" || op.name === "delete")) {
      return { data: null, error: null };
    }
    if (failList) return { data: null, error: { message: "offline" } };
    const range = ops.find((op) => op.name === "range");
    const [from, to] = (range?.args ?? [0, 100]) as [number, number];
    const readFilter = ops.find((op) => op.name === "eq" && op.args[0] === "is_read");
    const filtered = readFilter ? rows.filter((row) => row.is_read === readFilter.args[1]) : rows;
    return { data: filtered.slice(from, to + 1), error: null };
  }
  if (table === "notification_preferences") {
    return { data: null, error: null };
  }
  if (table === "push_subscriptions") {
    return { data: null, count: 0, error: null };
  }
  return { data: [], error: null };
}

function ShowLocation() {
  const location = useLocation();
  return <p data-testid="location">{location.pathname + location.hash}</p>;
}

function LanguageSwitch() {
  const { setLanguage } = useLanguage();
  return (
    <button type="button" onClick={() => setLanguage("ms")}>
      to-bm
    </button>
  );
}

/** The bell's drop-down (found through the bell, since Settings also has an "Alerts" section). */
function bellPanel(): HTMLElement {
  const bell = screen.getByRole("button", { name: /^Alerts,/ });
  const panel = document.getElementById(bell.getAttribute("aria-controls") ?? "");
  if (!panel) throw new Error("bell panel is not open");
  return panel;
}

function renderApp(path = "/notifications") {
  return render(
    <LanguageProvider>
      <MemoryRouter initialEntries={[path]}>
        <LanguageSwitch />
        <AppRoutes />
        <ShowLocation />
      </MemoryRouter>
    </LanguageProvider>,
  );
}

beforeEach(() => {
  vi.stubEnv("VITE_SUPABASE_URL", "https://example.supabase.co");
  vi.stubEnv("VITE_SUPABASE_ANON_KEY", "anon-key");
  mocks.session = { user: { id: OWNER_ID, email: "owner@test" }, access_token: "x.e30.y" };
  mocks.query.mockReset().mockImplementation(answer);
  mocks.rpc.mockReset().mockImplementation((name: string) => Promise.resolve({
    data: name === "get_legal_status" ? {
      terms_version: TERMS_VERSION, privacy_version: PRIVACY_VERSION, training_version: TRAINING_VERSION,
      accepted_at: "2026-12-07T00:00:00Z", is_demo: false, training_allowed: false,
    } : null,
    error: null,
  }));
  mocks.removeChannel.mockReset();
  mocks.realtimeHandler = null;
  mocks.statusHandler = null;
  mocks.channelCount = 0;
  unread = 0;
  rows = [];
  failList = false;
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("Alerts bell", () => {
  it("shows the unread count and updates live when a new alert arrives", async () => {
    unread = 1;
    rows = [alert()];
    renderApp("/settings");

    expect(await screen.findByRole("button", { name: "Alerts, 1 new" })).toBeInTheDocument();

    // A customer report arrives: the database row is added, Realtime tells the app.
    unread = 2;
    rows = [alert({ id: "n2", type: "customer_report", title_en: "Customer paid but got nothing" }), ...rows];
    act(() => mocks.realtimeHandler?.());

    expect(await screen.findByRole("button", { name: "Alerts, 2 new" })).toBeInTheDocument();
    expect(mocks.channelCount).toBe(1);
  });

  it("opens the newest alerts, and Mark all as read clears the count", async () => {
    const user = userEvent.setup();
    unread = 1;
    rows = [alert()];
    renderApp("/settings");

    await user.click(await screen.findByRole("button", { name: "Alerts, 1 new" }));
    const panel = bellPanel();
    expect(within(panel).getByRole("link", { name: "Sold out: Milo Can" })).toHaveAttribute("href", "/machines#machine-m1");

    unread = 0;
    await user.click(within(panel).getByRole("button", { name: "Mark all as read" }));

    const update = mocks.query.mock.calls.find(([table, ops]) => table === "notifications" && (ops as Op[]).some((op) => op.name === "update"));
    expect((update?.[1] as Op[]).find((op) => op.name === "update")?.args[0]).toEqual({ is_read: true });
    expect(await screen.findByRole("button", { name: "Alerts, none new" })).toBeInTheDocument();
  });

  it("tapping an alert opens its page and marks it read", async () => {
    const user = userEvent.setup();
    unread = 1;
    rows = [alert()];
    renderApp("/settings");

    await user.click(await screen.findByRole("button", { name: "Alerts, 1 new" }));
    await user.click(within(bellPanel()).getByRole("link", { name: "Sold out: Milo Can" }));

    expect(screen.getByTestId("location")).toHaveTextContent("/machines#machine-m1");
    await waitFor(() =>
      expect(
        mocks.query.mock.calls.some(
          ([table, ops]) =>
            table === "notifications" &&
            (ops as Op[]).some((op) => op.name === "update") &&
            (ops as Op[]).some((op) => op.name === "eq" && op.args[0] === "id" && op.args[1] === "n1"),
        ),
      ).toBe(true),
    );
  });

  it("adds Alerts to the side menu with the new count in words", async () => {
    unread = 3;
    rows = [alert()];
    renderApp("/settings");

    const menu = await screen.findByRole("navigation", { name: "Primary navigation" });
    const link = await within(menu).findByRole("link", { name: "Alerts 3 new" });
    expect(link).toHaveAttribute("href", "/notifications");
  });

  it("is not shown to guests and opens no live link", async () => {
    mocks.session = null;
    renderApp("/settings");
    await screen.findByRole("heading", { name: "Settings" });
    expect(screen.queryByRole("button", { name: /^Alerts/ })).not.toBeInTheDocument();
    expect(
      within(screen.getByRole("navigation", { name: "Primary navigation" })).queryByRole("link", { name: /^Alerts/ }),
    ).not.toBeInTheDocument();
    expect(mocks.channelCount).toBe(0);
  });

  it("stops listening when the app closes", async () => {
    const view = renderApp("/settings");
    await screen.findByRole("button", { name: "Alerts, none new" });
    view.unmount();
    expect(mocks.removeChannel).toHaveBeenCalledTimes(1);
  });
});

describe("Alerts page", () => {
  async function alertsMain() {
    await screen.findByRole("heading", { name: "Alerts", level: 1 });
    return screen.getByRole("main");
  }

  it("offers the phone alert choices only when this device and app can use them", async () => {
    const view = renderApp("/notifications");
    await screen.findByRole("heading", { name: "Alerts", level: 1 });
    // Test browser has no phone alert support and no key: no link to an empty card.
    expect(screen.queryByRole("link", { name: "Choose which alerts reach your phone" })).not.toBeInTheDocument();
    view.unmount();

    vi.stubEnv("VITE_VAPID_PUBLIC_KEY", "BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U");
    vi.stubGlobal("Notification", Object.assign(function Notification() {}, { permission: "default" }));
    vi.stubGlobal("PushManager", function PushManager() {});
    Object.defineProperty(navigator, "serviceWorker", {
      configurable: true,
      value: { getRegistration: vi.fn().mockResolvedValue(undefined), ready: new Promise(() => undefined) },
    });
    try {
      renderApp("/notifications");
      expect(await screen.findByRole("link", { name: "Choose which alerts reach your phone" })).toHaveAttribute(
        "href",
        "/settings#alert-settings",
      );
    } finally {
      Reflect.deleteProperty(navigator, "serviceWorker");
      vi.stubEnv("VITE_VAPID_PUBLIC_KEY", "");
    }
  });

  it("lists alerts with urgency in words, the machine link, and switches language", async () => {
    const user = userEvent.setup();
    unread = 1;
    rows = [alert(), alert({ id: "n2", type: "approval", severity: "high", title_en: "Waiting for your OK: RM 420.00", title_ms: "Menunggu kelulusan anda: RM 420.00", is_read: true, resolved_at: new Date().toISOString(), action_url: "/fleet#approval-inbox" })];
    renderApp();

    const main = await alertsMain();
    expect(await within(main).findByRole("heading", { name: "Sold out: Milo Can" })).toBeInTheDocument();
    const [first, second] = within(main).getAllByRole("article");
    expect(within(first).getByText("Urgent")).toBeInTheDocument();
    expect(within(first).getByText("New")).toBeInTheDocument();
    expect(within(second).getByText("Fixed")).toBeInTheDocument();
    expect(within(second).getByRole("link", { name: "Approval required: RM 420.00" })).toHaveAttribute("href", "/fleet#approval-inbox");
    expect(within(first).getByText("5 minutes ago")).toBeInTheDocument();
    const openLinks = within(main).getAllByRole("link", { name: "Open" });
    expect(openLinks.map((link) => link.getAttribute("href"))).toEqual(["/machines#machine-m1", "/fleet#approval-inbox"]);

    await user.click(screen.getByRole("button", { name: "to-bm" }));
    expect(await within(main).findByRole("heading", { name: "Habis dijual: Milo Can" })).toBeInTheDocument();
    const [firstMs, secondMs] = within(main).getAllByRole("article");
    expect(within(firstMs).getByText("Segera")).toBeInTheDocument();
    expect(within(firstMs).getByText("5 minit lalu")).toBeInTheDocument();
    expect(within(secondMs).getByRole("link", { name: "Kelulusan diperlukan: RM 420.00" })).toHaveAttribute("href", "/fleet#approval-inbox");
  });

  it("updates generic stored report and approval titles without replacing specific report details", async () => {
    rows = [
      alert({ id: "generic", type: "customer_report", severity: "info", title_en: "New customer message", title_ms: "Mesej baharu daripada pelanggan" }),
      alert({ id: "payment", type: "customer_report", title_en: "Customer paid but got nothing", title_ms: "Pelanggan sudah bayar tetapi tidak dapat barang" }),
      alert({ id: "approval", type: "approval", title_en: "Waiting for your OK", title_ms: "Menunggu kelulusan anda", action_url: "/fleet#approval-inbox" }),
    ];
    renderApp();

    const main = within(await alertsMain());
    expect(await main.findByRole("heading", { name: "New customer report" })).toBeInTheDocument();
    expect(main.getByRole("heading", { name: "Customer paid but got nothing" })).toBeInTheDocument();
    expect(main.getByRole("heading", { name: "Approval required" })).toBeInTheDocument();

    await userEvent.setup().click(screen.getByRole("button", { name: "to-bm" }));
    expect(main.getByRole("heading", { name: "Laporan baharu daripada pelanggan" })).toBeInTheDocument();
    expect(main.getByRole("heading", { name: "Pelanggan sudah bayar tetapi tidak dapat barang" })).toBeInTheDocument();
    expect(main.getByRole("heading", { name: "Kelulusan diperlukan" })).toBeInTheDocument();
  });

  it("filters to new alerts, marks one read and removes one", async () => {
    const user = userEvent.setup();
    unread = 1;
    rows = [alert(), alert({ id: "n2", is_read: true, title_en: "Running low: Teh" })];
    renderApp();
    const main = await alertsMain();
    await within(main).findByRole("heading", { name: "Running low: Teh" });

    await user.click(within(main).getByRole("button", { name: "New" }));
    await waitFor(() => expect(within(main).queryByRole("heading", { name: "Running low: Teh" })).not.toBeInTheDocument());
    expect(within(main).getByRole("heading", { name: "Sold out: Milo Can" })).toBeInTheDocument();

    await user.click(within(main).getByRole("button", { name: "Mark as read" }));
    await user.click(within(main).getByRole("button", { name: "Remove alert: Sold out: Milo Can" }));

    const writes = mocks.query.mock.calls
      .filter(([table]) => table === "notifications")
      .map(([, ops]) => (ops as Op[]).map((op) => op.name))
      .filter((names) => names.includes("update") || names.includes("delete"));
    expect(writes).toEqual([["update", "eq"], ["delete", "eq"]]);
  });

  it("shows more alerts page by page", async () => {
    const user = userEvent.setup();
    rows = Array.from({ length: 25 }, (_, index) => alert({ id: `n${index}`, title_en: `Alert ${index}`, is_read: true }));
    renderApp();
    const main = await alertsMain();
    await within(main).findByRole("heading", { name: "Alert 0" });
    expect(within(main).queryByRole("heading", { name: "Alert 20" })).not.toBeInTheDocument();

    await user.click(within(main).getByRole("button", { name: "Show more" }));
    expect(await within(main).findByRole("heading", { name: "Alert 24" })).toBeInTheDocument();
    expect(within(main).queryByRole("button", { name: "Show more" })).not.toBeInTheDocument();
  });

  it("shows a friendly empty state and an error with Try again", async () => {
    const user = userEvent.setup();
    failList = true;
    renderApp();
    const main = await alertsMain();
    expect(await within(main).findByText(/couldn't load your alerts/)).toBeInTheDocument();

    failList = false;
    await user.click(within(main).getByRole("button", { name: "Try again" }));
    expect(await within(main).findByRole("heading", { name: "No alerts yet" })).toBeInTheDocument();
  });

  it("asks guests to sign in", async () => {
    mocks.session = null;
    renderApp();
    expect(await screen.findByRole("heading", { name: "Sign in to see your alerts" })).toBeInTheDocument();
  });
});

describe("Phone alert settings", () => {
  function renderSettings() {
    return render(
      <LanguageProvider>
        <MemoryRouter>
          <NotificationSettings />
        </MemoryRouter>
      </LanguageProvider>,
    );
  }

  /** A browser that supports Web Push, with the owner's answer to the permission question. */
  function stubPushBrowser(answer: NotificationPermission) {
    const subscription = {
      endpoint: "https://fcm.googleapis.com/fcm/send/abc",
      toJSON: () => ({ keys: { p256dh: "p".repeat(87), auth: "a".repeat(22) } }),
      unsubscribe: vi.fn().mockResolvedValue(true),
    };
    const pushManager = { getSubscription: vi.fn().mockResolvedValue(null), subscribe: vi.fn().mockResolvedValue(subscription) };
    const requestPermission = vi.fn().mockResolvedValue(answer);
    vi.stubGlobal("Notification", Object.assign(function Notification() {}, { permission: "default", requestPermission }));
    vi.stubGlobal("PushManager", function PushManager() {});
    Object.defineProperty(navigator, "serviceWorker", {
      configurable: true,
      value: {
        register: vi.fn().mockResolvedValue({ pushManager }),
        ready: Promise.resolve({ pushManager }),
        getRegistration: vi.fn().mockResolvedValue(undefined),
      },
    });
    return { requestPermission, pushManager };
  }

  afterEach(() => {
    Reflect.deleteProperty(navigator, "serviceWorker");
  });

  it("says when the browser cannot show phone alerts", async () => {
    renderSettings();
    expect(await screen.findByText(/This browser can't show phone alerts/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Turn on phone alerts" })).not.toBeInTheDocument();
  });

  it("asks permission only after the button, then saves the phone and turns alerts on", async () => {
    const user = userEvent.setup();
    vi.stubEnv("VITE_VAPID_PUBLIC_KEY", "BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U");
    const { requestPermission, pushManager } = stubPushBrowser("granted");
    renderSettings();

    const button = await screen.findByRole("button", { name: "Turn on phone alerts" });
    expect(requestPermission).not.toHaveBeenCalled();
    await user.click(button);

    expect(await screen.findByText("Phone alerts are on for this device.")).toBeInTheDocument();
    expect(requestPermission).toHaveBeenCalledTimes(1);
    expect(pushManager.subscribe).toHaveBeenCalledWith(expect.objectContaining({ userVisibleOnly: true }));
    expect(mocks.rpc).toHaveBeenCalledWith("save_push_subscription", expect.objectContaining({ p_endpoint: "https://fcm.googleapis.com/fcm/send/abc" }));
    const upsert = mocks.query.mock.calls
      .filter(([table]) => table === "notification_preferences")
      .map(([, ops]) => (ops as Op[]).find((op) => op.name === "upsert"))
      .find(Boolean);
    expect(upsert?.args[0]).toEqual(expect.objectContaining({ owner_id: OWNER_ID, push_enabled: true, preferred_language: "en" }));
    // Now the owner can choose kinds and quiet hours.
    expect(screen.getByRole("checkbox", { name: "Sold out" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Hold phone alerts during quiet hours" })).not.toBeChecked();
  });

  it("keeps in-app alerts and explains when the owner says no", async () => {
    const user = userEvent.setup();
    vi.stubEnv("VITE_VAPID_PUBLIC_KEY", "BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U");
    const { pushManager } = stubPushBrowser("denied");
    renderSettings();

    const button = await screen.findByRole("button", { name: "Turn on phone alerts" });
    (globalThis.Notification as unknown as { permission: string }).permission = "denied";
    await user.click(button);

    expect(await screen.findByText(/This browser is blocking alerts/)).toBeInTheDocument();
    expect(pushManager.subscribe).not.toHaveBeenCalled();
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("is off for the shared demo account", async () => {
    vi.stubEnv("VITE_DEMO_EMAIL", DEMO_EMAIL);
    vi.stubEnv("VITE_DEMO_PASSWORD", "demo-pass");
    mocks.session = { user: { id: OWNER_ID, email: DEMO_EMAIL }, access_token: "x.e30.y" };
    renderSettings();
    expect(await screen.findByText("Phone alerts are off for the shared demo account.")).toBeInTheDocument();
  });
});

describe("Push helpers and QR link address", () => {
  it("turns the public key into 65 bytes", () => {
    const bytes = vapidKeyToBytes("BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U");
    expect(bytes).toHaveLength(65);
    expect(bytes[0]).toBe(4);
  });

  it("never prints a localhost address on a QR sticker", () => {
    expect(getReportLinkOrigin({ origin: "http://localhost:5173", hostname: "localhost" }, "")).toBe(PRODUCTION_APP_URL);
    expect(getReportLinkOrigin({ origin: "http://127.0.0.1:5173", hostname: "127.0.0.1" }, "")).toBe(PRODUCTION_APP_URL);
    expect(getReportLinkOrigin({ origin: "https://vendraloop.vercel.app", hostname: "vendraloop.vercel.app" }, "")).toBe(
      "https://vendraloop.vercel.app",
    );
    expect(getReportLinkOrigin({ origin: "http://localhost:5173", hostname: "localhost" }, "https://vendraloop.example")).toBe(
      "https://vendraloop.example",
    );
    expect(PRODUCTION_APP_URL).toBe("https://vendraloop.vercel.app");
  });
});
