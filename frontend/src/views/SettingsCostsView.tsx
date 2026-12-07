import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Calendar, Coins, RefreshCw, Search, Smartphone } from "lucide-react";
import { api } from "../lib/api";
import { formatDateTime, formatDuration, formatUsd } from "../lib/format";

export function SettingsCostsView({ isOnline }: { isOnline: boolean }) {
  const queryClient = useQueryClient();
  const [searchInput, setSearchInput] = useState("");
  const [submittedQ, setSubmittedQ] = useState("");

  const usageQuery = useQuery({
    queryKey: ["dashboard-usage"],
    queryFn: () => api.usage(),
  });

  const calendarStatusQuery = useQuery({
    queryKey: ["calendar-status"],
    queryFn: () => api.calendarStatus(),
  });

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
  const swActive = typeof navigator !== "undefined" && "serviceWorker" in navigator;

  return (
    <div className="space-y-6">
      <h1 className="text-xl font-bold">Ricerca Globale, Costi &amp; PWA</h1>

      {/* Global Search */}
      <section className="rounded-2xl border border-[var(--mimir-border)] bg-[var(--mimir-surface)] p-5 shadow-sm">
        <h2 className="mb-3 text-base font-bold">Ricerca Globale Ibrida</h2>
        <search>
          <form onSubmit={handleSearch} className="flex gap-2">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--mimir-muted)]" />
              <input
                type="search"
                aria-label="Ricerca globale"
                placeholder="Cerca persone, eventi, task, idee, regali, sfoghi..."
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                className="min-h-12 w-full rounded-xl border border-[var(--mimir-border)] bg-[var(--mimir-surface-2)] pl-10 pr-3.5 text-sm"
              />
            </div>
            <button
              type="submit"
              className="min-h-12 rounded-xl bg-[var(--mimir-accent)] px-5 text-sm font-semibold text-white hover:bg-[var(--mimir-accent-hover)]"
            >
              Cerca
            </button>
          </form>
        </search>

        {searchQuery.isFetching ? (
          <p className="mt-3 text-sm text-[var(--mimir-muted)]">Ricerca in corso...</p>
        ) : searchQuery.data ? (
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {[
              { title: "Persone", items: searchQuery.data.people.map((p) => p.display_name) },
              { title: "Eventi", items: searchQuery.data.events.map((e) => e.title) },
              { title: "Task", items: searchQuery.data.tasks.map((t) => t.title) },
              { title: "Idee", items: searchQuery.data.ideas.map((i) => i.title) },
              { title: "Record", items: searchQuery.data.records.map((r) => `${r.kind}: ${r.title}`) },
            ].map((grp) => (
              <div
                key={grp.title}
                className="rounded-xl border border-[var(--mimir-border)] bg-[var(--mimir-surface-2)] p-3"
              >
                <p className="mb-1.5 text-xs font-bold uppercase text-[var(--mimir-muted)]">
                  {grp.title} ({grp.items.length})
                </p>
                {grp.items.length === 0 ? (
                  <p className="text-xs text-[var(--mimir-muted)]">Nessun risultato</p>
                ) : (
                  <ul className="space-y-1 text-sm">
                    {grp.items.map((label, idx) => (
                      <li key={idx} className="truncate">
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
      <section className="rounded-2xl border border-[var(--mimir-border)] bg-[var(--mimir-surface)] p-5 shadow-sm">
        <div className="mb-4 flex items-center gap-2">
          <Coins className="h-5 w-5 text-emerald-400" />
          <h2 className="text-base font-bold">
            Spese Gemini ({usage?.month_label ?? "Mese corrente"})
          </h2>
        </div>

        {usageQuery.isLoading ? (
          <p className="text-sm text-[var(--mimir-muted)]">Caricamento statistiche...</p>
        ) : usage ? (
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="rounded-xl bg-[var(--mimir-surface-2)] p-3.5">
                <p className="text-xs text-[var(--mimir-muted)]">Spesa mese corrente</p>
                <p className="mt-1 text-2xl font-bold">
                  {formatUsd(usage.current_month.cost_usd_est)}
                </p>
                <p className="text-xs text-[var(--mimir-muted)]">
                  su ${usage.monthly_credit_usd.toFixed(2)} credito Google AI Pro
                </p>
              </div>
              <div className="rounded-xl bg-[var(--mimir-surface-2)] p-3.5">
                <p className="text-xs text-[var(--mimir-muted)]">Vocali questo mese</p>
                <p className="mt-1 text-2xl font-bold">{usage.current_month.recordings_count}</p>
                <p className="text-xs text-[var(--mimir-muted)]">
                  Totale storico: {usage.all_time.recordings_count}
                </p>
              </div>
              <div className="rounded-xl bg-[var(--mimir-surface-2)] p-3.5">
                <p className="text-xs text-[var(--mimir-muted)]">Token mese (In / Out / Think)</p>
                <p className="mt-1 text-sm font-mono font-semibold">
                  {usage.current_month.input_tokens.toLocaleString("it-IT")} /{" "}
                  {usage.current_month.output_tokens.toLocaleString("it-IT")} /{" "}
                  {usage.current_month.thought_tokens.toLocaleString("it-IT")}
                </p>
              </div>
            </div>

            <div>
              <div className="mb-1 flex justify-between text-xs text-[var(--mimir-muted)]">
                <span>Consumo credito mensile ($10/mese)</span>
                <span>{pctUsed.toFixed(1)}%</span>
              </div>
              <div className="h-2.5 overflow-hidden rounded-full bg-[var(--mimir-surface-2)]">
                <div
                  className="h-full rounded-full bg-emerald-500 transition-all"
                  style={{ width: `${pctUsed}%` }}
                />
              </div>
            </div>

            {usage.recent_costs.length > 0 ? (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-[var(--mimir-border)] text-[var(--mimir-muted)]">
                      <th className="py-2 pr-3">Data</th>
                      <th className="py-2 pr-3">Durata</th>
                      <th className="py-2 pr-3">Token (In/Out)</th>
                      <th className="py-2 text-right">Costo</th>
                    </tr>
                  </thead>
                  <tbody>
                    {usage.recent_costs.map((rc) => (
                      <tr key={rc.id} className="border-b border-[var(--mimir-border)]/50">
                        <td className="py-2 pr-3">{formatDateTime(rc.created_at)}</td>
                        <td className="py-2 pr-3 font-mono">{formatDuration(rc.duration_sec)}</td>
                        <td className="py-2 pr-3 font-mono">
                          {rc.input_tokens}/{rc.output_tokens}
                        </td>
                        <td className="py-2 text-right font-mono font-semibold">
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
      <section className="rounded-2xl border border-[var(--mimir-border)] bg-[var(--mimir-surface)] p-5 shadow-sm">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Calendar className="h-5 w-5 text-[var(--mimir-accent)]" />
            <h2 className="text-base font-bold">Google Calendar Sync (2-Way)</h2>
          </div>
          {calendarStatusQuery.data?.configured ? (
            <button
              type="button"
              onClick={() => syncCalendarMutation.mutate()}
              disabled={syncCalendarMutation.isPending}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-[var(--mimir-accent)] px-3.5 text-xs font-semibold text-white hover:bg-[var(--mimir-accent-hover)] disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${syncCalendarMutation.isPending ? "animate-spin" : ""}`}
              />
              <span>{syncCalendarMutation.isPending ? "Sincronizzo..." : "Sincronizza ora"}</span>
            </button>
          ) : null}
        </div>

        {calendarStatusQuery.isLoading ? (
          <p className="text-sm text-[var(--mimir-muted)]">Verifica stato Google Calendar...</p>
        ) : calendarStatusQuery.data ? (
          <div className="space-y-3 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                  calendarStatusQuery.data.configured
                    ? "bg-emerald-500/15 text-emerald-500"
                    : "bg-slate-500/15 text-[var(--mimir-muted)]"
                }`}
              >
                {calendarStatusQuery.data.configured ? "Configurato" : "Non configurato"}
              </span>
              {calendarStatusQuery.data.calendar_id ? (
                <span className="font-mono text-xs text-[var(--mimir-muted)]">
                  {calendarStatusQuery.data.calendar_id}
                </span>
              ) : null}
            </div>

            {calendarStatusQuery.data.reason ? (
              <p className="text-xs text-[var(--mimir-muted)]">{calendarStatusQuery.data.reason}</p>
            ) : null}

            <div className="grid gap-3 sm:grid-cols-4">
              <div className="rounded-xl bg-[var(--mimir-surface-2)] p-3">
                <p className="text-xs text-[var(--mimir-muted)]">Eventi sync</p>
                <p className="mt-0.5 text-lg font-bold">
                  {calendarStatusQuery.data.synced_events_count}
                </p>
              </div>
              <div className="rounded-xl bg-[var(--mimir-surface-2)] p-3">
                <p className="text-xs text-[var(--mimir-muted)]">Task (due_at) sync</p>
                <p className="mt-0.5 text-lg font-bold">
                  {calendarStatusQuery.data.synced_tasks_count}
                </p>
              </div>
              <div className="rounded-xl bg-[var(--mimir-surface-2)] p-3">
                <p className="text-xs text-[var(--mimir-muted)]">In coda push</p>
                <p className="mt-0.5 text-lg font-bold">
                  {calendarStatusQuery.data.pending_count}
                </p>
              </div>
              <div className="rounded-xl bg-[var(--mimir-surface-2)] p-3">
                <p className="text-xs text-[var(--mimir-muted)]">Ultimo pull</p>
                <p className="mt-0.5 text-xs font-medium">
                  {calendarStatusQuery.data.last_pull_at
                    ? formatDateTime(calendarStatusQuery.data.last_pull_at)
                    : "Mai"}
                </p>
              </div>
            </div>

            {calendarStatusQuery.data.last_error ? (
              <p className="rounded-xl bg-rose-500/10 p-2.5 text-xs text-rose-500">
                Ultimo errore: {calendarStatusQuery.data.last_error}
              </p>
            ) : null}

            {syncCalendarMutation.isSuccess ? (
              <p className="text-xs text-emerald-500">
                Sync completata — Pull: +{syncCalendarMutation.data.pull.created} creati,{" "}
                {syncCalendarMutation.data.pull.updated} aggiornati,{" "}
                {syncCalendarMutation.data.pull.deleted} eliminati · Push retry:{" "}
                {syncCalendarMutation.data.push.succeeded}/{syncCalendarMutation.data.push.retried}.
              </p>
            ) : null}
          </div>
        ) : null}
      </section>

      {/* PWA & Pixel Share Target Info */}
      <section className="rounded-2xl border border-[var(--mimir-border)] bg-[var(--mimir-surface)] p-5 shadow-sm">
        <div className="mb-2 flex items-center gap-2">
          <Smartphone className="h-5 w-5 text-[var(--mimir-accent)]" />
          <h2 className="text-base font-bold">PWA &amp; Pixel 6a Share Target</h2>
        </div>
        <p className="text-sm text-[var(--mimir-muted)]">
          Stato Raspberry: <strong>{isOnline ? "Online" : "Offline"}</strong> · Service Worker:{" "}
          <strong>{swActive ? "Supportato" : "Non supportato"}</strong>.
        </p>
        <p className="mt-2 text-sm text-[var(--mimir-muted)]">
          Su Pixel 6a apri l&apos;URL HTTPS Tailscale in Chrome → menu <strong>Aggiungi a schermata Home / Installa app</strong>.
          Da quel momento potrai registrare col Registratore Google nativo e fare{" "}
          <strong>Condividi → MIMIR</strong> anche offline.
        </p>
      </section>
    </div>
  );
}
