import type { ReactNode } from "react";
import {
  CalendarCheck2,
  CloudUpload,
  Inbox,
  Lightbulb,
  LogOut,
  Mic,
  Radio,
  Settings,
  Users,
  WifiOff,
} from "lucide-react";

export type AppTab = "home" | "inbox" | "agenda" | "ideas" | "people" | "settings";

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

const NAV_ITEMS: Array<{ id: AppTab; label: string; shortLabel: string; icon: typeof Mic }> = [
  { id: "home", label: "Home & REC", shortLabel: "Home", icon: Mic },
  { id: "inbox", label: "Inbox Conferme", shortLabel: "Inbox", icon: Inbox },
  { id: "agenda", label: "Agenda & Liste", shortLabel: "Agenda", icon: CalendarCheck2 },
  { id: "ideas", label: "Idee", shortLabel: "Idee", icon: Lightbulb },
  { id: "people", label: "Persone & Diario", shortLabel: "Persone", icon: Users },
  { id: "settings", label: "Costi & Cerca", shortLabel: "Costi", icon: Settings },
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
  return (
    <div className="min-h-dvh pb-20 md:pb-0">
      {/* Persistent Top Header */}
      <header className="sticky top-0 z-30 border-b border-[var(--mimir-border)] bg-[var(--mimir-surface)]/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-2.5">
          <div className="flex items-center gap-3">
            <img src="/icons/icon.svg" alt="" className="h-9 w-9 rounded-xl" />
            <div>
              <span className="text-base font-bold tracking-tight">M.I.M.I.R.</span>
              <span className="hidden text-xs text-[var(--mimir-muted)] sm:block">
                Memory, Ideas, Meetings &amp; Records
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {queuedOfflineCount > 0 ? (
              <button
                type="button"
                onClick={() => onSelectTab("home")}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-amber-500/30 bg-amber-500/15 px-3 text-xs font-medium text-amber-500"
              >
                <CloudUpload className="h-3.5 w-3.5" />
                <span>{queuedOfflineCount} in coda</span>
              </button>
            ) : null}

            {/* Semaforo Casa Online / Offline */}
            <div
              role="status"
              aria-live="polite"
              className={`inline-flex min-h-10 items-center gap-2 rounded-full border px-3 text-xs font-semibold ${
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
              className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl text-[var(--mimir-muted)] hover:bg-[var(--mimir-surface-2)] hover:text-[var(--mimir-text)]"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </header>

      <div className="mx-auto flex max-w-7xl gap-6 px-4 py-5">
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

      {/* Mobile Bottom Tab Bar */}
      <nav
        aria-label="Menu mobile"
        className="fixed inset-x-0 bottom-0 z-30 border-t border-[var(--mimir-border)] bg-[var(--mimir-surface)]/95 backdrop-blur-md md:hidden"
      >
        <div className="grid grid-cols-6">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                className={`relative flex min-h-14 flex-col items-center justify-center gap-0.5 px-1 text-[11px] font-medium ${
                  active ? "text-[var(--mimir-accent)]" : "text-[var(--mimir-muted)]"
                }`}
              >
                <Icon className="h-5 w-5" />
                <span className="truncate">{item.shortLabel}</span>
                {item.id === "inbox" && pendingInboxCount > 0 ? (
                  <span className="absolute right-2 top-1.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-amber-500 px-1 text-[10px] font-bold text-slate-950">
                    {pendingInboxCount}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
