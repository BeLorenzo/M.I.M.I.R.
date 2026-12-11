import { useEffect, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell, BellOff, Calendar, Coins, RefreshCw, Search, Send } from "lucide-react";
import { useI18n } from "../i18n/I18nContext";
import { api } from "../lib/api";
import { formatDateTime, formatDuration, formatUsd } from "../lib/format";

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = window.atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export function SettingsCostsView() {
  const { locale, t, recordKindLabel } = useI18n();
  const queryClient = useQueryClient();
  const [searchInput, setSearchInput] = useState("");
  const [submittedQ, setSubmittedQ] = useState("");
  const [devicePushSubscribed, setDevicePushSubscribed] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);
  const [pushMessage, setPushMessage] = useState<string | null>(null);
  const [pushError, setPushError] = useState<string | null>(null);

  const pushSupported =
    typeof window !== "undefined" &&
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window;

  const usageQuery = useQuery({
    queryKey: ["dashboard-usage"],
    queryFn: () => api.usage(),
  });

  const calendarStatusQuery = useQuery({
    queryKey: ["calendar-status"],
    queryFn: () => api.calendarStatus(),
  });

  const pushStatusQuery = useQuery({
    queryKey: ["notifications-status"],
    queryFn: () => api.notificationsStatus(),
  });

  useEffect(() => {
    if (!pushSupported) return;
    void navigator.serviceWorker.ready
      .then((reg) => reg.pushManager.getSubscription())
      .then((sub) => setDevicePushSubscribed(Boolean(sub)))
      .catch(() => undefined);
  }, [pushSupported]);

  const syncCalendarMutation = useMutation({
    mutationFn: () => api.triggerCalendarSync(),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["calendar-status"] }),
        queryClient.invalidateQueries({ queryKey: ["events"] }),
        queryClient.invalidateQueries({ queryKey: ["tasks"] }),
      ]);
    },
  });

  const testPushMutation = useMutation({
    mutationFn: () => api.sendTestPush(),
    onSuccess: (res) => {
      setPushError(null);
      setPushMessage(`${res.sent} OK, ${res.failed} failed`);
      void queryClient.invalidateQueries({ queryKey: ["notifications-status"] });
    },
    onError: (err) => {
      setPushMessage(null);
      setPushError(err instanceof Error ? err.message : t("settings_pushEnableErr"));
    },
  });

  const handleEnablePush = async () => {
    if (!pushSupported) return;
    const vapidKey = pushStatusQuery.data?.vapid_public_key;
    if (!vapidKey) {
      setPushError(t("settings_pushVapidMissing"));
      return;
    }
    setPushBusy(true);
    setPushError(null);
    setPushMessage(null);
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        setPushError(t("settings_pushPermissionDenied"));
        return;
      }
      const reg = await navigator.serviceWorker.ready;
      let sub = await reg.pushManager.getSubscription();
      if (!sub) {
        sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(vapidKey),
        });
      }
      const json = sub.toJSON();
      if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) {
        throw new Error(t("settings_pushIncompleteSub"));
      }
      await api.subscribePush({
        endpoint: json.endpoint,
        keys: { p256dh: json.keys.p256dh, auth: json.keys.auth },
        device_label: navigator.userAgent.includes("Android") ? "Android PWA" : "Desktop Browser",
      });
      setDevicePushSubscribed(true);
      setPushMessage(t("settings_pushEnabledMsg"));
      await queryClient.invalidateQueries({ queryKey: ["notifications-status"] });
    } catch (err) {
      setPushError(err instanceof Error ? err.message : t("settings_pushEnableErr"));
    } finally {
      setPushBusy(false);
    }
  };

  const handleDisablePush = async () => {
    if (!pushSupported) return;
    setPushBusy(true);
    setPushError(null);
    setPushMessage(null);
    try {
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      if (sub) {
        const endpoint = sub.endpoint;
        await sub.unsubscribe();
        await api.unsubscribePush(endpoint);
      }
      setDevicePushSubscribed(false);
      setPushMessage(t("settings_pushDisabledMsg"));
      await queryClient.invalidateQueries({ queryKey: ["notifications-status"] });
    } catch (err) {
      setPushError(err instanceof Error ? err.message : t("settings_pushDisableErr"));
    } finally {
      setPushBusy(false);
    }
  };

  const searchQuery = useQuery({
    queryKey: ["global-search", submittedQ],
    queryFn: () => api.globalSearch(submittedQ),
    enabled: submittedQ.length > 0,
  });

  const handleSearch = (e: FormEvent) => {
    e.preventDefault();
    setSubmittedQ(searchInput.trim());
  };

  const usage = usageQuery.data;
  const pctUsed = usage
    ? Math.min(100, (usage.current_month.cost_usd_est / usage.monthly_credit_usd) * 100)
    : 0;

  return (
    <div className="space-y-6 pb-24 md:pb-6">
      <h1 className="font-display text-2xl font-normal tracking-tight sm:text-3xl">
        {t("settings_title")}
      </h1>

      {/* Global Search */}
      <section className="rounded-2xl border border-[var(--mimir-border)] bg-[var(--mimir-surface)] p-5">
        <h2 className="font-display mb-3.5 text-xl font-normal sm:text-2xl">
          {t("settings_hybridSearchTitle")}
        </h2>
        <search>
          <form onSubmit={handleSearch} className="flex gap-2">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--mimir-muted)]" />
              <input
                type="search"
                aria-label={t("settings_searchAria")}
                placeholder={t("settings_searchPlaceholder")}
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                className="mimir-input min-h-12 w-full rounded-xl pl-10 pr-3.5 text-sm"
              />
            </div>
            <button
              type="submit"
              className="min-h-12 shrink-0 rounded-xl bg-[var(--mimir-accent)] px-5 text-sm font-semibold text-[var(--mimir-accent-ink)] transition hover:bg-[var(--mimir-accent-hover)]"
            >
              {t("common_search")}
            </button>
          </form>
        </search>

        {searchQuery.isFetching ? (
          <p className="mt-3 text-sm text-[var(--mimir-muted)]">{t("settings_searching")}</p>
        ) : searchQuery.data ? (
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {[
              {
                title: t("settings_groupPeople"),
                items: searchQuery.data.people.map((p) => p.display_name),
              },
              {
                title: t("settings_groupEvents"),
                items: searchQuery.data.events.map((ev) => ev.title),
              },
              {
                title: t("settings_groupTasks"),
                items: searchQuery.data.tasks.map((tk) => tk.title),
              },
              {
                title: t("settings_groupIdeas"),
                items: searchQuery.data.ideas.map((i) => i.title),
              },
              {
                title: t("settings_groupRecords"),
                items: searchQuery.data.records.map(
                  (r) => `${recordKindLabel(r.kind)}: ${r.title}`
                ),
              },
            ].map((grp) => (
              <div key={grp.title} className="rounded-xl bg-[var(--mimir-well)] p-3.5">
                <p className="font-tabular mb-1.5 text-xs font-semibold uppercase tracking-wider text-[var(--mimir-muted)]">
                  {grp.title} ({grp.items.length})
                </p>
                {grp.items.length === 0 ? (
                  <p className="text-xs text-[var(--mimir-muted)]">{t("settings_noResults")}</p>
                ) : (
                  <ul className="divide-y divide-[var(--mimir-border-subtle)] text-sm">
                    {grp.items.map((label, idx) => (
                      <li key={idx} className="truncate py-1 first:pt-0 last:pb-0">
                        {label}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ))}
          </div>
        ) : null}
      </section>

      {/* Token Costs */}
      <section className="rounded-2xl border border-[var(--mimir-border)] bg-[var(--mimir-surface)] p-5">
        <div className="mb-4 flex items-center gap-2.5">
          <Coins className="h-5 w-5 text-[var(--mimir-accent)]" />
          <h2 className="font-display text-xl font-normal sm:text-2xl">
            {t("settings_geminiCostsTitle", {
              month: usage?.month_label ?? t("settings_currentMonthFallback"),
            })}
          </h2>
        </div>

        {usageQuery.isLoading ? (
          <p className="text-sm text-[var(--mimir-muted)]">{t("settings_loadingStats")}</p>
        ) : usage ? (
          <div className="space-y-5">
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="rounded-xl bg-[var(--mimir-well)] p-4">
                <p className="text-xs text-[var(--mimir-muted)]">{t("settings_spendThisMonth")}</p>
                <p className="font-display mt-1 text-3xl text-[var(--mimir-accent)]">
                  {formatUsd(usage.current_month.cost_usd_est)}
                </p>
                <p className="font-tabular mt-1 text-xs text-[var(--mimir-muted)]">
                  {t("settings_googleAiProCredit", {
                    credit: usage.monthly_credit_usd.toFixed(2),
                  })}
                </p>
              </div>
              <div className="rounded-xl bg-[var(--mimir-well)] p-4">
                <p className="text-xs text-[var(--mimir-muted)]">
                  {t("settings_recordingsThisMonth")}
                </p>
                <p className="font-display mt-1 text-3xl text-[var(--mimir-text)]">
                  {usage.current_month.recordings_count}
                </p>
                <p className="font-tabular mt-1 text-xs text-[var(--mimir-muted)]">
                  {t("settings_allTimeTotal", { count: usage.all_time.recordings_count })}
                </p>
              </div>
              <div className="rounded-xl bg-[var(--mimir-well)] p-4">
                <p className="text-xs text-[var(--mimir-muted)]">
                  {t("settings_monthlyTokensLabel")}
                </p>
                <p className="font-tabular mt-2 text-sm font-semibold text-[var(--mimir-text)]">
                  {usage.current_month.input_tokens.toLocaleString(locale)} /{" "}
                  {usage.current_month.output_tokens.toLocaleString(locale)} /{" "}
                  {usage.current_month.thought_tokens.toLocaleString(locale)}
                </p>
              </div>
            </div>

            <div>
              <div className="mb-1.5 flex justify-between text-xs text-[var(--mimir-muted)]">
                <span>{t("settings_monthlyCreditUsage")}</span>
                <span className="font-tabular font-semibold text-[var(--mimir-text)]">
                  {pctUsed.toFixed(1)}%
                </span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-[var(--mimir-well)]">
                <div
                  className="h-full rounded-full bg-[var(--mimir-accent)] transition-all"
                  style={{ width: `${pctUsed}%` }}
                />
              </div>
            </div>

            {usage.recent_costs.length > 0 ? (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-[var(--mimir-border)] text-[var(--mimir-muted)]">
                      <th className="py-2 pr-3 font-semibold uppercase tracking-wider">
                        {t("settings_colDate")}
                      </th>
                      <th className="py-2 pr-3 font-semibold uppercase tracking-wider">
                        {t("settings_colDuration")}
                      </th>
                      <th className="py-2 pr-3 font-semibold uppercase tracking-wider">
                        {t("settings_colTokens")}
                      </th>
                      <th className="py-2 text-right font-semibold uppercase tracking-wider">
                        {t("settings_colCost")}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--mimir-border-subtle)]">
                    {usage.recent_costs.map((rc) => (
                      <tr key={rc.id}>
                        <td className="font-tabular py-2.5 pr-3 text-[var(--mimir-muted)]">
                          {formatDateTime(rc.created_at, locale)}
                        </td>
                        <td className="font-tabular py-2.5 pr-3">
                          {formatDuration(rc.duration_sec)}
                        </td>
                        <td className="font-tabular py-2.5 pr-3">
                          {rc.input_tokens}/{rc.output_tokens}
                        </td>
                        <td className="font-tabular py-2.5 text-right font-semibold text-[var(--mimir-text)]">
                          {formatUsd(rc.cost_usd_est)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
          </div>
        ) : null}
      </section>

      {/* Google Calendar Sync */}
      <section className="rounded-2xl border border-[var(--mimir-border)] bg-[var(--mimir-surface)] p-5">
        <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <Calendar className="h-5 w-5 text-[var(--mimir-accent)]" />
            <h2 className="font-display text-xl font-normal sm:text-2xl">
              {t("settings_gcalTitle")}
            </h2>
          </div>
          {calendarStatusQuery.data?.configured ? (
            <button
              type="button"
              onClick={() => syncCalendarMutation.mutate()}
              disabled={syncCalendarMutation.isPending}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-[var(--mimir-accent)] px-3.5 text-xs font-semibold text-[var(--mimir-accent-ink)] transition hover:bg-[var(--mimir-accent-hover)] disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${syncCalendarMutation.isPending ? "animate-spin" : ""}`}
              />
              <span>
                {syncCalendarMutation.isPending
                  ? t("agenda_syncing")
                  : `${t("agenda_syncNow")} ${t("agenda_syncNowSuffix")}`.trim()}
              </span>
            </button>
          ) : null}
        </div>

        {calendarStatusQuery.isLoading ? (
          <p className="text-sm text-[var(--mimir-muted)]">{t("settings_checkingGcal")}</p>
        ) : calendarStatusQuery.data ? (
          <div className="space-y-3.5 text-sm">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
              <span className="inline-flex items-center gap-2 font-semibold text-[var(--mimir-text)]">
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    calendarStatusQuery.data.configured
                      ? "bg-[var(--mimir-success)]"
                      : "bg-[var(--mimir-muted)]"
                  }`}
                />
                <span>
                  {calendarStatusQuery.data.configured
                    ? t("settings_configured")
                    : t("settings_notConfigured")}
                </span>
              </span>
              {calendarStatusQuery.data.calendar_id ? (
                <span className="font-tabular text-[var(--mimir-muted)]">
                  {calendarStatusQuery.data.calendar_id}
                </span>
              ) : null}
            </div>

            {calendarStatusQuery.data.reason ? (
              <p className="text-xs text-[var(--mimir-muted)]">{calendarStatusQuery.data.reason}</p>
            ) : null}

            <div className="grid gap-3 sm:grid-cols-4">
              <div className="rounded-xl bg-[var(--mimir-well)] p-3.5">
                <p className="text-xs text-[var(--mimir-muted)]">{t("settings_syncedEvents")}</p>
                <p className="font-tabular mt-1 text-lg font-semibold">
                  {calendarStatusQuery.data.synced_events_count}
                </p>
              </div>
              <div className="rounded-xl bg-[var(--mimir-well)] p-3.5">
                <p className="text-xs text-[var(--mimir-muted)]">{t("settings_syncedDueTasks")}</p>
                <p className="font-tabular mt-1 text-lg font-semibold">
                  {calendarStatusQuery.data.synced_tasks_count}
                </p>
              </div>
              <div className="rounded-xl bg-[var(--mimir-well)] p-3.5">
                <p className="text-xs text-[var(--mimir-muted)]">{t("settings_pendingPush")}</p>
                <p className="font-tabular mt-1 text-lg font-semibold">
                  {calendarStatusQuery.data.pending_count}
                </p>
              </div>
              <div className="rounded-xl bg-[var(--mimir-well)] p-3.5">
                <p className="text-xs text-[var(--mimir-muted)]">{t("settings_lastPull")}</p>
                <p className="font-tabular mt-1 text-xs font-medium">
                  {calendarStatusQuery.data.last_pull_at
                    ? formatDateTime(calendarStatusQuery.data.last_pull_at, locale)
                    : t("settings_never")}
                </p>
              </div>
            </div>

            {calendarStatusQuery.data.last_error ? (
              <p className="rounded-r-xl border-l-2 border-[var(--mimir-danger)] bg-[var(--mimir-danger-soft)] px-3.5 py-2.5 text-xs text-[var(--mimir-danger)]">
                {t("settings_lastError", { error: calendarStatusQuery.data.last_error })}
              </p>
            ) : null}

            {syncCalendarMutation.isSuccess ? (
              <p className="font-tabular text-xs text-[var(--mimir-success)]">
                {t("settings_syncSummary", {
                  created: syncCalendarMutation.data.pull.created,
                  updated: syncCalendarMutation.data.pull.updated,
                  deleted: syncCalendarMutation.data.pull.deleted,
                  succeeded: syncCalendarMutation.data.push.succeeded,
                  retried: syncCalendarMutation.data.push.retried,
                })}
              </p>
            ) : null}
          </div>
        ) : null}
      </section>

      {/* Web Push Notifications (PWA) */}
      <section className="rounded-2xl border border-[var(--mimir-border)] bg-[var(--mimir-surface)] p-5">
        <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <Bell className="h-5 w-5 text-[var(--mimir-accent)]" />
            <h2 className="font-display text-xl font-normal sm:text-2xl">
              {t("settings_webPushTitle")}
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {pushSupported && pushStatusQuery.data?.configured ? (
              devicePushSubscribed ? (
                <button
                  type="button"
                  onClick={() => void handleDisablePush()}
                  disabled={pushBusy}
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-[var(--mimir-border)] bg-[var(--mimir-well)] px-3.5 text-xs font-semibold text-[var(--mimir-text)] transition hover:border-[var(--mimir-danger)]/60 disabled:opacity-50"
                >
                  <BellOff className="h-3.5 w-3.5 text-[var(--mimir-danger)]" />
                  <span>{t("settings_disableHere")}</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void handleEnablePush()}
                  disabled={pushBusy}
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-[var(--mimir-accent)] px-3.5 text-xs font-semibold text-[var(--mimir-accent-ink)] transition hover:bg-[var(--mimir-accent-hover)] disabled:opacity-50"
                >
                  <Bell className="h-3.5 w-3.5" />
                  <span>{pushBusy ? t("settings_enabling") : t("settings_enableDevice")}</span>
                </button>
              )
            ) : null}

            {pushStatusQuery.data?.configured &&
            (pushStatusQuery.data.active_subscriptions_count > 0 || devicePushSubscribed) ? (
              <button
                type="button"
                onClick={() => testPushMutation.mutate()}
                disabled={testPushMutation.isPending}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-[var(--mimir-border)] bg-[var(--mimir-well)] px-3.5 text-xs font-semibold text-[var(--mimir-text)] transition hover:border-[var(--mimir-accent)] disabled:opacity-50"
              >
                <Send className="h-3.5 w-3.5 text-[var(--mimir-accent)]" />
                <span>{testPushMutation.isPending ? t("settings_sending") : t("settings_sendTest")}</span>
              </button>
            ) : null}
          </div>
        </div>

        {pushStatusQuery.isLoading ? (
          <p className="text-sm text-[var(--mimir-muted)]">{t("settings_checkingPush")}</p>
        ) : pushStatusQuery.data ? (
          <div className="space-y-2.5 text-sm">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
              <span className="inline-flex items-center gap-2 font-semibold text-[var(--mimir-text)]">
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    pushStatusQuery.data.configured
                      ? "bg-[var(--mimir-success)]"
                      : "bg-[var(--mimir-muted)]"
                  }`}
                />
                <span>
                  {pushStatusQuery.data.configured
                    ? t("settings_vapidActive")
                    : t("settings_notConfigured")}
                </span>
              </span>
              <span className="text-[var(--mimir-muted)]">
                {t("settings_activeDevices")}{" "}
                <strong className="font-tabular text-[var(--mimir-text)]">
                  {pushStatusQuery.data.active_subscriptions_count}
                </strong>
              </span>
              <span className="font-tabular text-[var(--mimir-muted)]">
                {t("settings_reminderConfig", {
                  minutes: pushStatusQuery.data.reminder_lead_minutes,
                  hour: String(pushStatusQuery.data.reminder_task_hour_local).padStart(2, "0"),
                })}
              </span>
            </div>

            {!pushSupported ? (
              <p className="text-xs text-[var(--mimir-warning)]">{t("settings_pushUnsupported")}</p>
            ) : null}

            {pushStatusQuery.data.reason ? (
              <p className="text-xs text-[var(--mimir-muted)]">{pushStatusQuery.data.reason}</p>
            ) : null}

            {pushMessage ? (
              <p className="text-xs text-[var(--mimir-success)]">{pushMessage}</p>
            ) : null}
            {pushError ? (
              <p className="text-xs text-[var(--mimir-danger)]">{pushError}</p>
            ) : null}
          </div>
        ) : null}
      </section>
    </div>
  );
}
