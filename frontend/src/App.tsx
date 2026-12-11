import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AppShell, type AppTab } from "./components/AppShell";
import { LoginView } from "./components/LoginView";
import { useOfflineSync } from "./hooks/useOfflineSync";
import { I18nProvider, useI18n } from "./i18n/I18nContext";
import { api } from "./lib/api";
import { ThemeProvider, useTheme } from "./theme/ThemeContext";
import { AgendaView } from "./views/AgendaView";
import { DiaryView } from "./views/DiaryView";
import { HomeView } from "./views/HomeView";
import { IdeasView } from "./views/IdeasView";
import { InboxView } from "./views/InboxView";
import { PeopleView } from "./views/PeopleView";
import { PersonalizeView } from "./views/PersonalizeView";
import { SettingsCostsView } from "./views/SettingsCostsView";
import { TasksView } from "./views/TasksView";

const SESSION_HINT_KEY = "mimir_has_session";
const VALID_TABS = new Set<AppTab>([
  "home",
  "inbox",
  "agenda",
  "tasks",
  "ideas",
  "people",
  "diary",
  "settings",
  "personalize",
]);

function readInitialTab(fallbackStartTab: AppTab): AppTab {
  try {
    const params = new URLSearchParams(window.location.search);
    const tab = params.get("tab") as AppTab | null;
    if (tab && VALID_TABS.has(tab)) {
      return tab;
    }
  } catch {
    // ignore URL parsing errors
  }
  return fallbackStartTab;
}

interface AppBodyProps {
  isOnline: boolean;
  isCheckingHealth: boolean;
  isAuthLoading: boolean;
  isAuthenticated: boolean;
  hasLocalSession: boolean;
  onLogin: (password: string) => Promise<void>;
  onLogout: () => Promise<void>;
}

function AppBody({
  isOnline,
  isCheckingHealth,
  isAuthLoading,
  isAuthenticated,
  hasLocalSession,
  onLogin,
  onLogout,
}: AppBodyProps) {
  const queryClient = useQueryClient();
  const { t, hydrateLanguage } = useI18n();
  const { appearance, hydrateAppearance } = useTheme();
  const [activeTab, setActiveTab] = useState<AppTab>(() =>
    readInitialTab(appearance.start_tab ?? "home")
  );
  const [focusedPersonId, setFocusedPersonId] = useState<string | null>(null);
  const [pendingQuickRec, setPendingQuickRec] = useState(false);
  const hydratedRef = useRef(false);
  const hadUrlTabRef = useRef((() => {
    try {
      const tab = new URLSearchParams(window.location.search).get("tab") as AppTab | null;
      return Boolean(tab && VALID_TABS.has(tab));
    } catch {
      return false;
    }
  })());

  const openPerson = (personId: string) => {
    setFocusedPersonId(personId);
    setActiveTab("people");
  };

  const handleQuickRec = () => {
    setActiveTab("home");
    setPendingQuickRec(true);
  };

  const settingsQuery = useQuery({
    queryKey: ["app-settings"],
    queryFn: () => api.getSettings(),
    enabled: isAuthenticated,
    staleTime: 60_000,
    retry: false,
  });

  useEffect(() => {
    if (!isAuthenticated) {
      hydratedRef.current = false;
      return;
    }
    if (settingsQuery.isSuccess && settingsQuery.data && !hydratedRef.current) {
      hydratedRef.current = true;
      hydrateLanguage(settingsQuery.data.language);
      hydrateAppearance(settingsQuery.data.appearance);
      if (!hadUrlTabRef.current) {
        const remoteStart = settingsQuery.data.appearance.start_tab;
        const hiddenSet = new Set<string>(settingsQuery.data.appearance.hidden_tabs ?? []);
        if (remoteStart && VALID_TABS.has(remoteStart) && !hiddenSet.has(remoteStart)) {
          setActiveTab(remoteStart);
        }
      }
    }
  }, [
    isAuthenticated,
    settingsQuery.isSuccess,
    settingsQuery.data,
    hydrateLanguage,
    hydrateAppearance,
  ]);

  useEffect(() => {
    if (appearance.hidden_tabs.includes(activeTab as (typeof appearance.hidden_tabs)[number])) {
      setActiveTab("home");
    }
  }, [appearance.hidden_tabs, activeTab]);

  const inboxCountQuery = useQuery({
    queryKey: ["staging", "pending"],
    queryFn: () => api.listStaging("pending"),
    enabled: isAuthenticated,
    refetchInterval: 30_000,
  });

  const {
    queuedItems,
    isSyncing,
    syncError,
    syncNow,
    enqueueLocal,
    removeItem,
    refreshQueue,
  } = useOfflineSync(isOnline, isAuthenticated);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    let dirty = false;
    if (params.get("shared")) {
      void refreshQueue().then(() => syncNow());
      dirty = true;
    }
    const tab = params.get("tab") as AppTab | null;
    if (tab && VALID_TABS.has(tab)) {
      setActiveTab(tab);
      dirty = true;
    }
    if (dirty) {
      window.history.replaceState({}, "", "/");
    }
  }, [refreshQueue, syncNow]);

  // Ensure cached query data reflects fresh auth state cleanly
  useEffect(() => {
    if (isAuthenticated) {
      void queryClient.invalidateQueries({ queryKey: ["app-settings"] });
    }
  }, [isAuthenticated, queryClient]);

  if (isOnline && isAuthLoading) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-4 bg-[var(--mimir-bg)] px-6 text-center">
        <img
          src="/icons/icon-v2.svg"
          alt=""
          className="h-12 w-12 rounded-xl border border-[var(--mimir-border)] bg-[var(--mimir-surface)] p-1.5 opacity-90"
        />
        <div className="space-y-1">
          <p className="font-display text-2xl tracking-wide text-[var(--mimir-text)]">M.I.M.I.R.</p>
          <p className="text-xs tracking-wide text-[var(--mimir-muted)]">
            {t("auth_checkingSession")}
          </p>
        </div>
      </div>
    );
  }

  const canEnterApp = isAuthenticated || (!isOnline && hasLocalSession);

  if (!canEnterApp) {
    return <LoginView isOnline={isOnline} onLogin={onLogin} />;
  }

  const pendingInboxCount = inboxCountQuery.data?.length ?? 0;

  return (
    <AppShell
      activeTab={activeTab}
      onSelectTab={setActiveTab}
      onQuickRec={handleQuickRec}
      isOnline={isOnline}
      isCheckingHealth={isCheckingHealth}
      pendingInboxCount={pendingInboxCount}
      queuedOfflineCount={queuedItems.length}
      onLogout={() => {
        const nextStart = appearance.start_tab ?? "home";
        setActiveTab(
          appearance.hidden_tabs.includes(nextStart as (typeof appearance.hidden_tabs)[number])
            ? "home"
            : nextStart
        );
        void onLogout();
      }}
    >
      {activeTab === "home" ? (
        <HomeView
          isOnline={isOnline}
          queuedItems={queuedItems}
          isSyncingQueue={isSyncing}
          syncError={syncError}
          onSyncNow={syncNow}
          onEnqueueLocal={enqueueLocal}
          onRemoveQueued={removeItem}
          onOpenInbox={() => setActiveTab("inbox")}
          autoStartRec={pendingQuickRec}
          onConsumeAutoStartRec={() => setPendingQuickRec(false)}
        />
      ) : null}
      {activeTab === "inbox" ? <InboxView /> : null}
      {activeTab === "agenda" ? <AgendaView onOpenPerson={openPerson} /> : null}
      {activeTab === "tasks" ? <TasksView onOpenPerson={openPerson} /> : null}
      {activeTab === "ideas" ? <IdeasView /> : null}
      {activeTab === "people" ? (
        <PeopleView
          focusedPersonId={focusedPersonId}
          onClearFocusedPerson={() => setFocusedPersonId(null)}
        />
      ) : null}
      {activeTab === "diary" ? <DiaryView onOpenPerson={openPerson} /> : null}
      {activeTab === "settings" ? <SettingsCostsView /> : null}
      {activeTab === "personalize" ? <PersonalizeView /> : null}
    </AppShell>
  );
}

export function App() {
  const queryClient = useQueryClient();
  const [hasLocalSession, setHasLocalSession] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(SESSION_HINT_KEY) === "1";
    } catch {
      return false;
    }
  });

  const healthQuery = useQuery({
    queryKey: ["health"],
    queryFn: () => api.health(),
    refetchInterval: 30_000,
    retry: false,
  });

  const isOnline = healthQuery.isSuccess && healthQuery.data?.status === "ok";

  const authQuery = useQuery({
    queryKey: ["auth", "me"],
    queryFn: () => api.me(),
    retry: false,
    enabled: isOnline,
  });

  const isAuthenticated = Boolean(authQuery.data?.authenticated);

  useEffect(() => {
    try {
      if (authQuery.isSuccess && authQuery.data?.authenticated) {
        window.localStorage.setItem(SESSION_HINT_KEY, "1");
        setHasLocalSession(true);
      } else if (isOnline && authQuery.isError) {
        window.localStorage.removeItem(SESSION_HINT_KEY);
        setHasLocalSession(false);
      }
    } catch {
      // ignore storage access issues
    }
  }, [authQuery.data, authQuery.isError, authQuery.isSuccess, isOnline]);

  const handleLogin = async (password: string) => {
    await api.login(password);
    try {
      window.localStorage.setItem(SESSION_HINT_KEY, "1");
    } catch {
      // ignore storage access issues
    }
    setHasLocalSession(true);
    queryClient.setQueryData(["auth", "me"], { authenticated: true });
    await queryClient.invalidateQueries({ queryKey: ["auth", "me"] });
  };

  const handleLogout = async () => {
    try {
      window.localStorage.removeItem(SESSION_HINT_KEY);
    } catch {
      // ignore storage access issues
    }
    setHasLocalSession(false);
    try {
      await api.logout();
    } finally {
      queryClient.setQueryData(["auth", "me"], { authenticated: false });
      queryClient.removeQueries({
        predicate: (query) =>
          query.queryKey[0] !== "health" && query.queryKey[0] !== "auth",
      });
    }
  };

  return (
    <I18nProvider isAuthenticated={isAuthenticated}>
      <ThemeProvider isAuthenticated={isAuthenticated}>
        <AppBody
          isOnline={isOnline}
          isCheckingHealth={healthQuery.isFetching}
          isAuthLoading={authQuery.isLoading}
          isAuthenticated={isAuthenticated}
          hasLocalSession={hasLocalSession}
          onLogin={handleLogin}
          onLogout={handleLogout}
        />
      </ThemeProvider>
    </I18nProvider>
  );
}

export default App;
