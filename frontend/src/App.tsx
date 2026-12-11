import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AppShell, type AppTab } from "./components/AppShell";
import { LoginView } from "./components/LoginView";
import { useOfflineSync } from "./hooks/useOfflineSync";
import { api } from "./lib/api";
import { AgendaView } from "./views/AgendaView";
import { DiaryView } from "./views/DiaryView";
import { HomeView } from "./views/HomeView";
import { IdeasView } from "./views/IdeasView";
import { InboxView } from "./views/InboxView";
import { PeopleView } from "./views/PeopleView";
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
]);

function readInitialTab(): AppTab {
  try {
    const params = new URLSearchParams(window.location.search);
    const tab = params.get("tab") as AppTab | null;
    if (tab && VALID_TABS.has(tab)) {
      return tab;
    }
  } catch {
    // ignore URL parsing errors
  }
  return "home";
}

export function App() {
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState<AppTab>(() => readInitialTab());
  const [focusedPersonId, setFocusedPersonId] = useState<string | null>(null);
  const [hasLocalSession, setHasLocalSession] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(SESSION_HINT_KEY) === "1";
    } catch {
      return false;
    }
  });

  const openPerson = (personId: string) => {
    setFocusedPersonId(personId);
    setActiveTab("people");
  };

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

  const handleLogin = async (password: string) => {
    await api.login(password);
    try {
      window.localStorage.setItem(SESSION_HINT_KEY, "1");
    } catch {
      // ignore storage access issues
    }
    setHasLocalSession(true);
    await queryClient.invalidateQueries({ queryKey: ["auth", "me"] });
  };

  const handleLogout = async () => {
    try {
      window.localStorage.removeItem(SESSION_HINT_KEY);
    } catch {
      // ignore storage access issues
    }
    setHasLocalSession(false);
    await api.logout();
    queryClient.clear();
  };

  if (isOnline && authQuery.isLoading) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-4 bg-[var(--mimir-bg)] px-6 text-center">
        <img
          src="/icons/icon-v2.svg"
          alt=""
          className="h-12 w-12 rounded-xl border border-[var(--mimir-border)] bg-[var(--mimir-surface)] p-1.5 opacity-90"
        />
        <div className="space-y-1">
          <p className="font-display text-2xl tracking-wide text-[var(--mimir-text)]">
            M.I.M.I.R.
          </p>
          <p className="text-xs tracking-wide text-[var(--mimir-muted)]">
            Verifica sessione M.I.M.I.R...
          </p>
        </div>
      </div>
    );
  }

  const canEnterApp = isAuthenticated || (!isOnline && hasLocalSession);

  if (!canEnterApp) {
    return <LoginView isOnline={isOnline} onLogin={handleLogin} />;
  }

  const pendingInboxCount = inboxCountQuery.data?.length ?? 0;

  return (
    <AppShell
      activeTab={activeTab}
      onSelectTab={setActiveTab}
      isOnline={isOnline}
      isCheckingHealth={healthQuery.isFetching}
      pendingInboxCount={pendingInboxCount}
      queuedOfflineCount={queuedItems.length}
      onLogout={() => void handleLogout()}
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
      {activeTab === "settings" ? <SettingsCostsView isOnline={isOnline} /> : null}
    </AppShell>
  );
}

export default App;
