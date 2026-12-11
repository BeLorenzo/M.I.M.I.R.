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
  Palette,
  Users,
  X,
} from "lucide-react";
import { useI18n } from "../i18n/I18nContext";
import { useTheme } from "../theme/ThemeContext";

export type AppTab =
  | "home"
  | "inbox"
  | "agenda"
  | "tasks"
  | "ideas"
  | "people"
  | "diary"
  | "settings"
  | "personalize";

interface AppShellProps {
  activeTab: AppTab;
  onSelectTab: (tab: AppTab) => void;
  onQuickRec?: () => void;
  isOnline: boolean;
  isCheckingHealth: boolean;
  pendingInboxCount: number;
  queuedOfflineCount: number;
  onLogout: () => void;
  children: ReactNode;
}

export function AppShell({
  activeTab,
  onSelectTab,
  onQuickRec,
  isOnline,
  isCheckingHealth,
  pendingInboxCount,
  queuedOfflineCount,
  onLogout,
  children,
}: AppShellProps) {
  const { t } = useI18n();
  const { appearance } = useTheme();
  const [drawerOpen, setDrawerOpen] = useState(false);

  const hiddenSet = new Set<string>(appearance.hidden_tabs);

  const allNavItems: Array<{ id: AppTab; label: string; icon: typeof Mic; dockLabel: string }> = [
    { id: "home", label: t("nav_home"), icon: Mic, dockLabel: t("nav_dockHome") },
    { id: "inbox", label: t("nav_inbox"), icon: Inbox, dockLabel: t("nav_dockInbox") },
    { id: "agenda", label: t("nav_agenda"), icon: Calendar, dockLabel: t("nav_dockAgenda") },
    { id: "tasks", label: t("nav_tasks"), icon: CheckSquare, dockLabel: t("nav_dockTasks") },
    { id: "ideas", label: t("nav_ideas"), icon: Lightbulb, dockLabel: t("nav_dockIdeas") },
    { id: "people", label: t("nav_people"), icon: Users, dockLabel: t("nav_dockPeople") },
    { id: "diary", label: t("nav_diary"), icon: BookOpen, dockLabel: t("nav_dockDiary") },
    { id: "settings", label: t("nav_settings"), icon: BarChart3, dockLabel: t("nav_dockSettings") },
  ];

  const navItems = allNavItems.filter((item) => !hiddenSet.has(item.id));

  const dockCatalog: Record<AppTab, { id: AppTab; label: string; fullLabel: string; Icon: typeof Mic }> = {
    home: { id: "home", label: t("nav_dockHome"), fullLabel: t("nav_home"), Icon: Mic },
    inbox: { id: "inbox", label: t("nav_dockInbox"), fullLabel: t("nav_inbox"), Icon: Inbox },
    agenda: { id: "agenda", label: t("nav_dockAgenda"), fullLabel: t("nav_agenda"), Icon: Calendar },
    tasks: { id: "tasks", label: t("nav_dockTasks"), fullLabel: t("nav_tasks"), Icon: CheckSquare },
    ideas: { id: "ideas", label: t("nav_dockIdeas"), fullLabel: t("nav_ideas"), Icon: Lightbulb },
    people: { id: "people", label: t("nav_dockPeople"), fullLabel: t("nav_people"), Icon: Users },
    diary: { id: "diary", label: t("nav_dockDiary"), fullLabel: t("nav_diary"), Icon: BookOpen },
    settings: { id: "settings", label: t("nav_dockSettings"), fullLabel: t("nav_settings"), Icon: BarChart3 },
    personalize: {
      id: "personalize",
      label: t("nav_dockPersonalize"),
      fullLabel: t("nav_personalize"),
      Icon: Palette,
    },
  };

  const dockItems = appearance.dock_tabs
    .filter((id) => !hiddenSet.has(id))
    .map((id) => dockCatalog[id])
    .filter(Boolean);
  const effectiveDockItems =
    dockItems.length >= 2
      ? dockItems
      : [dockCatalog.home, dockCatalog.personalize];

  const dockColsClass =
    effectiveDockItems.length <= 2
      ? "grid-cols-2"
      : effectiveDockItems.length === 3
        ? "grid-cols-3"
        : effectiveDockItems.length === 4
          ? "grid-cols-4"
          : "grid-cols-5";

  const allTabLabels: Record<AppTab, string> = {
    home: t("nav_home"),
    inbox: t("nav_inbox"),
    agenda: t("nav_agenda"),
    tasks: t("nav_tasks"),
    ideas: t("nav_ideas"),
    people: t("nav_people"),
    diary: t("nav_diary"),
    settings: t("nav_settings"),
    personalize: t("nav_personalize"),
  };

  const activeTitle = allTabLabels[activeTab] ?? t("nav_home");
  const isDesktopTopbar = appearance.desktop_topbar;
  const isMobileDock = appearance.mobile_dock;

  const containerMaxWidth = "max-w-7xl";
  const sidebarWidthClass = "w-56";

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
        <div
          className={`mx-auto flex ${containerMaxWidth} items-center justify-between gap-2 px-3 py-2.5 sm:px-4`}
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              aria-label={t("nav_openMenu")}
              aria-expanded={drawerOpen}
              aria-controls="mimir-mobile-drawer"
              className="-ml-1.5 inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-xl text-[var(--mimir-text)] transition hover:bg-[var(--mimir-surface-2)] md:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>

            <img
              src="/icons/icon-v2.svg"
              alt=""
              className="h-8 w-8 shrink-0 rounded-lg sm:h-9 sm:w-9"
            />
            <div className="min-w-0">
              <span className="font-display block truncate text-xl leading-tight tracking-wide text-[var(--mimir-text)]">
                <span className="md:hidden">{activeTitle}</span>
                <span className="hidden md:inline">M.I.M.I.R.</span>
              </span>
              <span className="hidden text-xs text-[var(--mimir-muted)] md:block">
                {t("nav_brandTagline")}
              </span>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            {/* Quick jump / instant REC button */}
            {activeTab !== "home" ? (
              <button
                type="button"
                onClick={() => {
                  if (appearance.quick_rec && onQuickRec) {
                    onQuickRec();
                  } else {
                    onSelectTab("home");
                  }
                }}
                aria-label={appearance.quick_rec ? t("nav_quickRecAria") : t("nav_backToRec")}
                title={appearance.quick_rec ? t("nav_quickRecTitle") : t("nav_backToRecTitle")}
                className={`inline-flex min-h-10 min-w-10 items-center justify-center rounded-full border border-[var(--mimir-border)] bg-[var(--mimir-surface-2)] text-[var(--mimir-danger)] transition hover:border-[var(--mimir-danger)] ${
                  appearance.quick_rec ? "gap-1.5 px-3" : "md:hidden"
                }`}
              >
                <Mic className="h-4 w-4 shrink-0" />
                {appearance.quick_rec ? (
                  <span className="hidden text-xs font-semibold sm:inline">
                    {t("nav_quickRecTitle")}
                  </span>
                ) : null}
              </button>
            ) : null}

            {/* Quick Inbox shortcut when items await confirmation */}
            {pendingInboxCount > 0 ? (
              <button
                type="button"
                onClick={() => onSelectTab("inbox")}
                aria-label={t("nav_pendingInboxAria", { count: pendingInboxCount })}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-[var(--mimir-border)] bg-[var(--mimir-surface-2)] px-2.5 text-xs font-medium text-[var(--mimir-text)] transition hover:border-[var(--mimir-accent)] md:hidden"
              >
                <span
                  className="h-1.5 w-1.5 rounded-full bg-[var(--mimir-accent)]"
                  aria-hidden="true"
                />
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
                <span className="font-tabular hidden sm:inline">
                  {t("nav_queuedCount", { count: queuedOfflineCount })}
                </span>
                <span className="font-tabular sm:hidden">{queuedOfflineCount}</span>
              </button>
            ) : null}

            {/* Server Online / Offline indicator */}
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
              <span
                className={`hidden sm:inline ${
                  isOnline ? "text-[var(--mimir-muted)]" : "text-[var(--mimir-danger)]"
                }`}
              >
                {isOnline ? t("nav_serverOnline") : t("nav_serverOffline")}
              </span>
              <span
                className={`sm:hidden ${
                  isOnline ? "text-[var(--mimir-text)]" : "text-[var(--mimir-danger)]"
                }`}
              >
                {isOnline ? t("nav_onlineShort") : t("nav_offlineShort")}
              </span>
            </div>

            {isDesktopTopbar ? (
              <button
                type="button"
                onClick={onLogout}
                aria-label={t("auth_signOut")}
                title={t("auth_signOut")}
                className="hidden min-h-11 min-w-11 items-center justify-center rounded-xl text-[var(--mimir-muted)] transition hover:bg-[var(--mimir-surface-2)] hover:text-[var(--mimir-text)] md:inline-flex"
              >
                <LogOut className="h-4 w-4" />
              </button>
            ) : null}
          </div>
        </div>

        {/* Horizontal Desktop Nav Bar when desktop_topbar is active */}
        {isDesktopTopbar ? (
          <div className="hidden border-t border-[var(--mimir-border-subtle)] bg-[var(--mimir-surface)]/95 md:block">
            <nav
              aria-label={t("nav_mainNavLabel")}
              className={`mx-auto flex ${containerMaxWidth} items-center justify-between gap-2 overflow-x-auto px-4 py-1.5`}
            >
              <div className="flex items-center gap-1">
                {navItems.map((item) => {
                  const Icon = item.icon;
                  const active = activeTab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => onSelectTab(item.id)}
                      className={`inline-flex min-h-10 shrink-0 items-center gap-2 rounded-xl px-3 text-xs font-semibold ${
                        active
                          ? "bg-[var(--mimir-accent)] text-[var(--mimir-accent-ink)]"
                          : "text-[var(--mimir-muted)] hover:bg-[var(--mimir-surface-2)] hover:text-[var(--mimir-text)]"
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      <span>{item.label}</span>
                      {item.id === "inbox" && pendingInboxCount > 0 ? (
                        <span
                          className={`font-tabular rounded-full px-1.5 py-0.5 text-[11px] font-semibold ${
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
              </div>

              <button
                type="button"
                onClick={() => onSelectTab("personalize")}
                className={`inline-flex min-h-10 shrink-0 items-center gap-2 rounded-xl px-3 text-xs font-semibold ${
                  activeTab === "personalize"
                    ? "bg-[var(--mimir-accent)] text-[var(--mimir-accent-ink)]"
                    : "text-[var(--mimir-muted)] hover:bg-[var(--mimir-surface-2)] hover:text-[var(--mimir-text)]"
                }`}
              >
                <Palette className="h-3.5 w-3.5" />
                <span>{t("nav_personalize")}</span>
              </button>
            </nav>
          </div>
        ) : null}
      </header>

      <div
        className={`mx-auto flex ${containerMaxWidth} gap-6 px-3 py-4 sm:px-4 sm:py-5 ${
          isMobileDock ? "pb-20 md:pb-5" : ""
        }`}
      >
        {/* Desktop Sidebar (shown when desktop_topbar is off) */}
        {!isDesktopTopbar ? (
          <aside className={`hidden ${sidebarWidthClass} shrink-0 md:block`}>
            <div className="sticky top-20 flex h-[calc(100dvh-6.25rem)] flex-col justify-between gap-4">
              <nav aria-label={t("nav_mainNavLabel")} className="space-y-1 overflow-y-auto pr-1">
                {navItems.map((item) => {
                  const Icon = item.icon;
                  const active = activeTab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => onSelectTab(item.id)}
                      className={`flex min-h-12 w-full items-center justify-between rounded-xl px-3.5 text-sm font-medium ${
                        active
                          ? "bg-[var(--mimir-accent)] text-[var(--mimir-accent-ink)] shadow-sm"
                          : "text-[var(--mimir-muted)] hover:bg-[var(--mimir-surface-2)] hover:text-[var(--mimir-text)]"
                      }`}
                    >
                      <span className="flex items-center gap-3">
                        <Icon className="h-4 w-4 shrink-0" />
                        <span className="truncate">{item.label}</span>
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

              {/* Bottom Desktop Footer: Personalize directly above Sign Out */}
              <div className="space-y-1 border-t border-[var(--mimir-border)] pt-3">
                <button
                  type="button"
                  onClick={() => onSelectTab("personalize")}
                  className={`flex min-h-12 w-full items-center gap-3 rounded-xl px-3.5 text-sm font-medium ${
                    activeTab === "personalize"
                      ? "bg-[var(--mimir-accent)] text-[var(--mimir-accent-ink)] shadow-sm"
                      : "text-[var(--mimir-muted)] hover:bg-[var(--mimir-surface-2)] hover:text-[var(--mimir-text)]"
                  }`}
                >
                  <Palette className="h-4 w-4 shrink-0" />
                  <span className="truncate">{t("nav_personalize")}</span>
                </button>

                <button
                  type="button"
                  onClick={onLogout}
                  className="flex min-h-12 w-full items-center gap-3 rounded-xl px-3.5 text-sm font-medium text-[var(--mimir-danger)] transition hover:bg-[var(--mimir-danger-soft)]"
                >
                  <LogOut className="h-4 w-4 shrink-0" />
                  <span className="truncate">{t("auth_signOut")}</span>
                </button>
              </div>
            </div>
          </aside>
        ) : null}

        {/* Main Content */}
        <main className="min-w-0 flex-1">{children}</main>
      </div>

      {/* Fixed Bottom Mobile Quick-Dock when mobile_dock is active */}
      {isMobileDock ? (
        <nav
          aria-label={t("nav_mainNavLabel")}
          className={`fixed inset-x-0 bottom-0 z-30 grid ${dockColsClass} items-center border-t border-[var(--mimir-border)] bg-[var(--mimir-surface)]/95 px-1 pt-1.5 backdrop-blur-md md:hidden`}
          style={{ paddingBottom: "max(0.5rem, env(safe-area-inset-bottom))" }}
        >
          {effectiveDockItems.map(({ id, label, fullLabel, Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                aria-label={fullLabel}
                onClick={() => onSelectTab(id)}
                className={`relative flex min-h-12 w-full flex-col items-center justify-center gap-0.5 rounded-xl px-1 text-[10px] font-semibold ${
                  active ? "text-[var(--mimir-accent)]" : "text-[var(--mimir-muted)]"
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span className="max-w-full truncate">{label}</span>
                {id === "inbox" && pendingInboxCount > 0 ? (
                  <span className="font-tabular absolute right-2 top-1 h-4 min-w-4 rounded-full bg-[var(--mimir-accent)] px-1 text-[10px] leading-4 text-[var(--mimir-accent-ink)]">
                    {pendingInboxCount}
                  </span>
                ) : null}
              </button>
            );
          })}
        </nav>
      ) : null}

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
        aria-label={t("nav_mobileDrawerLabel")}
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
                <span>{isOnline ? t("nav_serverOnline") : t("nav_offlineMode")}</span>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setDrawerOpen(false)}
            aria-label={t("nav_closeMenu")}
            className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl text-[var(--mimir-muted)] transition hover:bg-[var(--mimir-surface-2)] hover:text-[var(--mimir-text)]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <nav aria-label={t("nav_mobileDrawerLabel")} className="flex-1 space-y-1 overflow-y-auto p-3">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => selectAndClose(item.id)}
                className={`flex min-h-12 w-full items-center justify-between rounded-xl px-3.5 text-sm font-medium ${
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

        {/* Bottom Mobile Drawer Footer: Personalize directly above Sign Out */}
        <div className="space-y-1 border-t border-[var(--mimir-border)] p-3">
          <button
            type="button"
            onClick={() => selectAndClose("personalize")}
            className={`flex min-h-12 w-full items-center gap-3 rounded-xl px-3.5 text-sm font-medium ${
              activeTab === "personalize"
                ? "bg-[var(--mimir-accent)] text-[var(--mimir-accent-ink)] shadow-sm"
                : "text-[var(--mimir-muted)] hover:bg-[var(--mimir-surface-2)] hover:text-[var(--mimir-text)]"
            }`}
          >
            <Palette className="h-4 w-4" />
            <span>{t("nav_personalize")}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setDrawerOpen(false);
              onLogout();
            }}
            className="flex min-h-12 w-full items-center gap-3 rounded-xl px-3.5 text-sm font-medium text-[var(--mimir-danger)] transition hover:bg-[var(--mimir-danger-soft)]"
          >
            <LogOut className="h-4 w-4" />
            <span>{t("auth_signOutSession")}</span>
          </button>
        </div>
      </aside>
    </div>
  );
}
