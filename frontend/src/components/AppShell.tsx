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
  Radio,
  Users,
  WifiOff,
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
              className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-xl border border-[var(--mimir-border)] bg-[var(--mimir-surface-2)] text-[var(--mimir-text)] md:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>

            <img src="/icons/icon.svg" alt="" className="h-8 w-8 shrink-0 rounded-xl sm:h-9 sm:w-9" />
            <div className="min-w-0">
              <span className="block truncate text-sm font-bold tracking-tight sm:text-base">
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
                className="inline-flex min-h-10 min-w-10 items-center justify-center rounded-full bg-rose-600/15 text-rose-500 hover:bg-rose-600/25 md:hidden"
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
                className="inline-flex min-h-10 items-center gap-1 rounded-full border border-amber-500/30 bg-amber-500/15 px-2.5 text-xs font-bold text-amber-500 md:hidden"
              >
                <Inbox className="h-3.5 w-3.5" />
                <span>{pendingInboxCount}</span>
              </button>
            ) : null}

            {queuedOfflineCount > 0 ? (
              <button
                type="button"
                onClick={() => onSelectTab("home")}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-amber-500/30 bg-amber-500/15 px-2.5 text-xs font-medium text-amber-500 sm:px-3"
              >
                <CloudUpload className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">{queuedOfflineCount} in coda</span>
                <span className="sm:hidden">{queuedOfflineCount}</span>
              </button>
            ) : null}

            {/* Semaforo Casa Online / Offline */}
            <div
              role="status"
              aria-live="polite"
              className={`inline-flex min-h-10 items-center gap-1.5 rounded-full border px-2.5 text-xs font-semibold sm:gap-2 sm:px-3 ${
                isOnline
                  ? "border-emerald-500/30 bg-emerald-500/15 text-emerald-500"
                  : "border-rose-500/30 bg-rose-500/15 text-rose-500"
              }`}
            >
              {isOnline ? (
                <Radio className={`h-3.5 w-3.5 ${isCheckingHealth ? "animate-pulse" : ""}`} />
              ) : (
                <WifiOff className="h-3.5 w-3.5" />
              )}
              <span className="hidden sm:inline">
                {isOnline ? "Raspberry Online" : "Casa Offline — luce o fibra giù"}
              </span>
              <span className="sm:hidden">{isOnline ? "Online" : "Offline"}</span>
            </div>

            <button
              type="button"
              onClick={onLogout}
              aria-label="Esci"
              title="Esci"
              className="hidden min-h-11 min-w-11 items-center justify-center rounded-xl text-[var(--mimir-muted)] hover:bg-[var(--mimir-surface-2)] hover:text-[var(--mimir-text)] md:inline-flex"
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
                      ? "bg-[var(--mimir-accent)] text-white shadow-sm"
                      : "text-[var(--mimir-muted)] hover:bg-[var(--mimir-surface-2)] hover:text-[var(--mimir-text)]"
                  }`}
                >
                  <span className="flex items-center gap-3">
                    <Icon className="h-4 w-4" />
                    <span>{item.label}</span>
                  </span>
                  {item.id === "inbox" && pendingInboxCount > 0 ? (
                    <span
                      className={`rounded-full px-2 py-0.5 text-xs font-bold ${
                        active
                          ? "bg-white/20 text-white"
                          : "bg-amber-500/20 text-amber-500"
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
          className="fixed inset-0 z-40 bg-slate-950/60 backdrop-blur-xs md:hidden"
          onClick={() => setDrawerOpen(false)}
          aria-hidden="true"
        />
      ) : null}
      <aside
        id="mimir-mobile-drawer"
        aria-label="Menu mobile a scomparsa"
        aria-hidden={!drawerOpen}
        className={`fixed inset-y-0 left-0 z-50 flex w-72 max-w-[82vw] flex-col border-r border-[var(--mimir-border)] bg-[var(--mimir-surface)] shadow-2xl transition-transform duration-200 ease-out md:hidden ${
          drawerOpen ? "translate-x-0" : "-translate-x-full pointer-events-none"
        }`}
      >
        <div className="flex items-center justify-between border-b border-[var(--mimir-border)] px-4 py-3">
          <div className="flex items-center gap-2.5">
            <img src="/icons/icon.svg" alt="" className="h-8 w-8 rounded-xl" />
            <div>
              <p className="text-sm font-bold leading-tight">M.I.M.I.R.</p>
              <p className="text-[11px] text-[var(--mimir-muted)]">
                {isOnline ? "Casa Online" : "Modalità Offline"}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setDrawerOpen(false)}
            aria-label="Chiudi menu"
            className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl text-[var(--mimir-muted)] hover:bg-[var(--mimir-surface-2)]"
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
                    ? "bg-[var(--mimir-accent)] text-white shadow-sm"
                    : "text-[var(--mimir-text)] hover:bg-[var(--mimir-surface-2)]"
                }`}
              >
                <span className="flex items-center gap-3">
                  <Icon className="h-4 w-4" />
                  <span>{item.label}</span>
                </span>
                {item.id === "inbox" && pendingInboxCount > 0 ? (
                  <span
                    className={`rounded-full px-2 py-0.5 text-xs font-bold ${
                      active
                        ? "bg-white/20 text-white"
                        : "bg-amber-500/20 text-amber-500"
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
            className="flex min-h-12 w-full items-center gap-3 rounded-xl px-3.5 text-sm font-medium text-rose-500 hover:bg-rose-500/10"
          >
            <LogOut className="h-4 w-4" />
            <span>Esci dalla sessione</span>
          </button>
        </div>
      </aside>
    </div>
  );
}
