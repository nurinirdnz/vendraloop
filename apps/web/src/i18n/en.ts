/** English user-facing copy written in plain, jargon-free language for vending owners. */
export const en = {
  appName: "VendraLoop",
  appSubtitle: "Vending operations workspace",
  nav: {
    home: "Home",
    machines: "Machines",
    shopping: "Restock list",
    insights: "Insights",
    fleet: "Fleet",
    settings: "Settings",
    primaryLabel: "Primary navigation",
    mobileLabel: "Mobile navigation",
  },
  language: {
    label: "Language",
    switchToMs: "Bahasa Melayu",
    switchToEn: "English",
  },
  home: {
    title: "Plan each machine visit with clear numbers",
    subtitle:
      "Check connection health, review account readiness, and test restock estimates in Malaysian Ringgit before adding your full fleet.",
  },
  health: {
    title: "Server connection",
    checking: "Checking connection to VendraLoop server...",
    connected: "Connected",
    degraded: "Needs attention",
    offline: "Not connected",
    refresh: "Check connection",
    versionLabel: "API version",
    environmentLabel: "Environment",
    databaseLabel: "Database",
    modelLabel: "Forecast model",
    statusReady: "Ready",
    statusUnconfigured: "Not set up yet",
    statusDegraded: "Needs attention",
  },
  auth: {
    title: "Owner account",
    configuredNote: "Supabase sign-in is configured. Account sign-in screens connect here in the next phase.",
    unconfiguredNote:
      "Account sign-in is not configured yet. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in apps/web/.env when your Supabase project is ready.",
    statusConfigured: "Configured",
    statusUnconfigured: "Local preview mode",
  },
  decision: {
    title: "Test a restock estimate",
    sampleBadge: "Sample slot data",
    sampleNotice:
      "Sample data for testing the live forecast connection — replace with your real machine slots after account setup.",
    stockLabel: "Current stock (units)",
    stockHelper: "Enter between 0 and 20 units for the sample Iced Coffee slot.",
    stockError: "Enter a whole number between 0 and 20 units.",
    emptyFlagLabel: "This slot ran empty before the end of the day",
    submitButton: "Check restock plan",
    loading: "Preparing your restock plan...",
    nextVisitLabel: "Suggested next visit",
    restockQtyLabel: "Suggested restock",
    costLabel: "Estimated restock cost",
    regretLabel: "Estimated missed-sale risk",
    modeColdStart: "Starter estimate (limited history)",
    modeMl: "Trained forecast model",
    unitsSuffix: "units",
  },
  machines: {
    title: "Your vending machines",
    emptyTitle: "No machines added yet",
    emptyDescription:
      "Connect your Supabase project in Settings to add machines, update slot counts, and track restock history.",
    emptyAction: "Open settings",
  },
  shopping: {
    title: "Restock shopping list",
    emptyTitle: "No items queued for restocking",
    emptyDescription:
      "Once your machines and slot counts are saved, VendraLoop will group required cartons and estimated RM costs here.",
    emptyAction: "Review machines",
  },
  insights: {
    title: "Stock and profit insights",
    emptyTitle: "No sales history recorded yet",
    emptyDescription:
      "Forecast accuracy comparisons, profit trends, and slow-moving slot alerts will appear here once sales logs are imported or recorded.",
    emptyAction: "Go to home",
  },
  fleet: {
    title: "Fleet map and routes",
    mapLabel: "Interactive Shah Alam fleet map",
    mapLoading: "Opening the Shah Alam map…",
    demoToggle: "20-Machine Shah Alam Demo Fleet",
    sampleBadge: "Simulated Demo Fleet",
    demoHint: "Turn on the demo fleet to explore 20 sample machine locations and plan a visit.",
    stockSlider: "Sparkling Water Depot Stock",
    sparklingWater: "Sparkling water",
    legend: "Machine statuses",
    healthy: "Healthy",
    refill: "Routine Refill",
    repair: "Needs Repair",
    bundled: "Refill + Repair Bundled",
    routeLoading: "Planning the demo route…",
    routeUnavailable: "The route planner is not available yet. You can still explore the demo map.",
    routeError: "We couldn't plan the route. Please try again.",
    routeSummary: "Proposed route",
    distance: "Total distance",
    travelCost: "Estimated travel cost",
    emergencyCost: "Estimated emergency costs avoided",
    tierTwo: "Tier-2 approval required",
    stockShortage: "Depot stock shortage",
    available: "Available",
    requested: "Requested",
    units: "units",
    stops: "Route stops",
    emptyRoute: "No stops are needed for this plan.",
  },
  settings: {
    title: "Workspace settings",
    languageSectionTitle: "Display language",
    languageSectionHelp: "Switch all labels, alerts, and notifications between English and Bahasa Melayu.",
    envSectionTitle: "Connection summary",
    apiEndpointLabel: "Backend API address",
    supabaseStatusLabel: "Supabase client",
  },
  notFound: {
    title: "We couldn't find that page",
    description: "The link may be out of date or the page has moved.",
    backHome: "Return to home",
  },
  errors: {
    boundaryTitle: "This screen ran into an unexpected problem",
    boundaryDescription: "Refresh the page to continue using VendraLoop.",
    retry: "Try again",
  },
  footer: {
    note: "VendraLoop base system — Malaysian vending operations workspace.",
  },
} as const;

export type TranslationDictionary = {
  [K in keyof typeof en]: (typeof en)[K] extends string
    ? string
    : { [P in keyof (typeof en)[K]]: string };
};
