import { useEffect, useState, type ReactNode } from "react";
import {
  BarChart3,
  BookOpen,
  Calendar,
  CheckSquare,
  CloudUpload,
  Inbox,
  Lightbulb,
  LogOut,
  Menu,
  Mic,
  Users,
  X,
} from "lucide-react";

export type AppTab =
  | "home"
  | "inbox"
  | "agenda"
  | "tasks"
  | "ideas"
  | "people"
  | "diary"
  | "settings";

interface AppShellProps {
  activeTab: AppTab;
  onSelectTab: (tab: AppTab) => void;
  isOnline: boolean;
  isCheckingHealth: boolean;
  pendingInboxCount: number;
  queuedOfflineCount: number;
  onLogout: () => void;
  children: ReactNode;
}

const NAV_ITEMS: Array<{ id: AppTab; label: string; icon: typeof Mic }> = [
  { id: "home", label: "Home & REC", icon: Mic },
  { id: "inbox", label: "Inbox Conferme", icon: Inbox },
  { id: "agenda", label: "Agenda", icon: Calendar },
  { id: "tasks", label: "Liste & Task", icon: CheckSquare },
  { id: "ideas", label: "Idee", icon: Lightbulb },
  { id: "people", label: "Persone", icon: Users },
  { id: "diary", label: "Diario & Sfoghi", icon: BookOpen },
  { id: "settings", label: "Costi & Cerca", icon: BarChart3 },
];

export function AppShell({
  activeTab,
  onSelectTab,
  isOnline,
  isCheckingHealth,
  pendingInboxCount,
  queuedOfflineCount,
  onLogout,
  children,
}: AppShellProps) {
  const [drawerOpen, setDrawerOpen] = useState(false);

  const activeNav = NAV_ITEMS.find((item) => item.id === activeTab) ?? NAV_ITEMS[0];

  useEffect(() => {
    if (!drawerOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setDrawerOpen(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [drawerOpen]);

  const selectAndClose = (tab: AppTab) => {
    onSelectTab(tab);
    setDrawerOpen(false);
  };

  return (
    <div className="min-h-dvh">
      {/* Persistent Top Header */}
      <header className="sticky top-0 z-30 border-b border-[var(--mimir-border)] bg-[var(--mimir-surface)]/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-2 px-3 py-2.5 sm:px-4">
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              aria-label="Apri menu di navigazione"
              aria-expanded={drawerOpen}
              aria-controls="mimir-mobile-drawer"
              className="-ml-1.5 inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-xl text-[var(--mimir-text)] transition hover:bg-[var(--mimir-surface-2)] md:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>

            <img src="/icons/icon-v2.svg" alt="" className="h-8 w-8 shrink-0 rounded-lg sm:h-9 sm:w-9" />
            <div className="min-w-0">
              <span className="font-display block truncate text-xl leading-tight tracking-wide text-[var(--mimir-text)]">
                <span className="md:hidden">{activeNav.label}</span>
                <span className="hidden md:inline">M.I.M.I.R.</span>
              </span>
              <span className="hidden text-xs text-[var(--mimir-muted)] md:block">
                Memory, Ideas, Meetings &amp; Records
              </span>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            {/* Quick jump back to Home/REC on mobile */}
            {activeTab !== "home" ? (
              <button
                type="button"
                onClick={() => onSelectTab("home")}
                aria-label="Vai a Home e REC"
                title="Torna a REC"
                className="inline-flex min-h-10 min-w-10 items-center justify-center rounded-full border border-[var(--mimir-border)] bg-[var(--mimir-surface-2)] text-[var(--mimir-danger)] transition hover:border-[var(--mimir-danger)] md:hidden"
              >
                <Mic className="h-4 w-4" />
              </button>
            ) : null}

            {/* Quick Inbox shortcut when items await confirmation */}
            {pendingInboxCount > 0 ? (
              <button
                type="button"
                onClick={() => onSelectTab("inbox")}
                aria-label={`${pendingInboxCount} conferme in Inbox`}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-[var(--mimir-border)] bg-[var(--mimir-surface-2)] px-2.5 text-xs font-medium text-[var(--mimir-text)] transition hover:border-[var(--mimir-accent)] md:hidden"
              >
                <span className="h-1.5 w-1.5 rounded-full bg-[var(--mimir-accent)]" aria-hidden="true" />
                <Inbox className="h-3.5 w-3.5 text-[var(--mimir-muted)]" />
                <span className="font-tabular">{pendingInboxCount}</span>
              </button>
            ) : null}

            {queuedOfflineCount > 0 ? (
              <button
                type="button"
                onClick={() => onSelectTab("home")}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-[var(--mimir-border)] bg-[var(--mimir-warning-soft)] px-2.5 text-xs font-medium text-[var(--mimir-warning)] sm:px-3"
              >
                <CloudUpload className="h-3.5 w-3.5" />
                <span className="font-tabular hidden sm:inline">{queuedOfflineCount} in coda</span>
                <span className="font-tabular sm:hidden">{queuedOfflineCount}</span>
              </button>
            ) : null}

            {/* Semaforo Casa Online / Offline */}
            <div
              role="status"
              aria-live="polite"
              className="inline-flex min-h-10 items-center gap-2 px-1.5 text-xs font-medium text-[var(--mimir-muted)] sm:px-2"
            >
              <span
                aria-hidden="true"
                className={`h-2 w-2 shrink-0 rounded-full ${
                  isOnline
                    ? `bg-[var(--mimir-success)] shadow-[0_0_8px_var(--mimir-success)] ${
                        isCheckingHealth ? "animate-pulse" : ""
                      }`
                    : "bg-[var(--mimir-danger)] shadow-[0_0_8px_var(--mimir-danger)]"
                }`}
              />
              <span className={`hidden sm:inline ${isOnline ? "text-[var(--mimir-muted)]" : "text-[var(--mimir-danger)]"}`}>
                {isOnline ? "Raspberry Online" : "Casa Offline — luce o fibra giù"}
              </span>
              <span className={`sm:hidden ${isOnline ? "text-[var(--mimir-text)]" : "text-[var(--mimir-danger)]"}`}>
                {isOnline ? "Online" : "Offline"}
              </span>
            </div>

            <button
              type="button"
              onClick={onLogout}
              aria-label="Esci"
              title="Esci"
              className="hidden min-h-11 min-w-11 items-center justify-center rounded-xl text-[var(--mimir-muted)] transition hover:bg-[var(--mimir-surface-2)] hover:text-[var(--mimir-text)] md:inline-flex"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </header>

      <div className="mx-auto flex max-w-7xl gap-6 px-3 py-4 sm:px-4 sm:py-5">
        {/* Desktop Sidebar */}
        <aside className="hidden w-56 shrink-0 md:block">
          <nav aria-label="Navigazione principale" className="sticky top-20 space-y-1">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectTab(item.id)}
                  className={`flex min-h-12 w-full items-center justify-between rounded-xl px-3.5 text-sm font-medium transition ${
                    active
                      ? "bg-[var(--mimir-accent)] text-[var(--mimir-accent-ink)] shadow-sm"
                      : "text-[var(--mimir-muted)] hover:bg-[var(--mimir-surface-2)] hover:text-[var(--mimir-text)]"
                  }`}
                >
                  <span className="flex items-center gap-3">
                    <Icon className="h-4 w-4" />
                    <span>{item.label}</span>
                  </span>
                  {item.id === "inbox" && pendingInboxCount > 0 ? (
                    <span
                      className={`font-tabular rounded-full px-2 py-0.5 text-xs font-semibold ${
                        active
                          ? "bg-[var(--mimir-accent-ink)]/15 text-[var(--mimir-accent-ink)]"
                          : "bg-[var(--mimir-accent-soft)] text-[var(--mimir-accent)]"
                      }`}
                    >
                      {pendingInboxCount}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </nav>
        </aside>

        {/* Main Content */}
        <main className="min-w-0 flex-1">{children}</main>
      </div>

      {/* Mobile Collapsible Side Drawer */}
      {drawerOpen ? (
        <div
          className="fixed inset-0 z-40 bg-black/60 backdrop-blur-md md:hidden"
          onClick={() => setDrawerOpen(false)}
          aria-hidden="true"
        />
      ) : null}
      <aside
        id="mimir-mobile-drawer"
        aria-label="Menu mobile a scomparsa"
        aria-hidden={!drawerOpen}
        inert={!drawerOpen}
        className={`fixed inset-y-0 left-0 z-50 flex w-72 max-w-[82vw] flex-col border-r border-[var(--mimir-border)] bg-[var(--mimir-surface)] shadow-2xl transition-transform duration-200 ease-out md:hidden ${
          drawerOpen ? "translate-x-0" : "-translate-x-full pointer-events-none"
        }`}
      >
        <div className="flex items-center justify-between border-b border-[var(--mimir-border)] px-4 py-3.5">
          <div className="flex items-center gap-2.5">
            <img src="/icons/icon-v2.svg" alt="" className="h-8 w-8 rounded-lg" />
            <div>
              <p className="font-display text-xl leading-tight tracking-wide text-[var(--mimir-text)]">
                M.I.M.I.R.
              </p>
              <p className="flex items-center gap-1.5 text-xs text-[var(--mimir-muted)]">
                <span
                  aria-hidden="true"
                  className={`h-1.5 w-1.5 rounded-full ${
                    isOnline ? "bg-[var(--mimir-success)]" : "bg-[var(--mimir-danger)]"
                  }`}
                />
                <span>{isOnline ? "Casa Online" : "Modalità Offline"}</span>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setDrawerOpen(false)}
            aria-label="Chiudi menu"
            className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl text-[var(--mimir-muted)] transition hover:bg-[var(--mimir-surface-2)] hover:text-[var(--mimir-text)]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <nav aria-label="Menu laterale mobile" className="flex-1 space-y-1 overflow-y-auto p-3">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => selectAndClose(item.id)}
                className={`flex min-h-12 w-full items-center justify-between rounded-xl px-3.5 text-sm font-medium transition ${
                  active
                    ? "bg-[var(--mimir-accent)] text-[var(--mimir-accent-ink)] shadow-sm"
                    : "text-[var(--mimir-muted)] hover:bg-[var(--mimir-surface-2)] hover:text-[var(--mimir-text)]"
                }`}
              >
                <span className="flex items-center gap-3">
                  <Icon className="h-4 w-4" />
                  <span>{item.label}</span>
                </span>
                {item.id === "inbox" && pendingInboxCount > 0 ? (
                  <span
                    className={`font-tabular rounded-full px-2 py-0.5 text-xs font-semibold ${
                      active
                        ? "bg-[var(--mimir-accent-ink)]/15 text-[var(--mimir-accent-ink)]"
                        : "bg-[var(--mimir-accent-soft)] text-[var(--mimir-accent)]"
                    }`}
                  >
                    {pendingInboxCount}
                  </span>
                ) : null}
              </button>
            );
          })}
        </nav>

        <div className="border-t border-[var(--mimir-border)] p-3">
          <button
            type="button"
            onClick={() => {
              setDrawerOpen(false);
              onLogout();
            }}
            className="flex min-h-12 w-full items-center gap-3 rounded-xl px-3.5 text-sm font-medium text-[var(--mimir-danger)] transition hover:bg-[var(--mimir-danger-soft)]"
          >
            <LogOut className="h-4 w-4" />
            <span>Esci dalla sessione</span>
          </button>
        </div>
      </aside>
    </div>
  );
}
