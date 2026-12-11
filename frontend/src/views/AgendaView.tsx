import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Calendar,
  Edit3,
  MapPin,
  Plus,
  RefreshCw,
  Trash2,
  User,
} from "lucide-react";
import { ModalDialog } from "../components/ModalDialog";
import { useI18n } from "../i18n/I18nContext";
import { api } from "../lib/api";
import {
  formatDateTime,
  formatTime,
  fromDatetimeLocalValue,
  toDatetimeLocalValue,
} from "../lib/format";
import type { EventItem } from "../types/api";

interface AgendaViewProps {
  onOpenPerson: (personId: string) => void;
}

export function AgendaView({ onOpenPerson }: AgendaViewProps) {
  const { locale, t, formatAgendaDayGroupLocalized } = useI18n();
  const queryClient = useQueryClient();
  const [showPast, setShowPast] = useState(false);

  // Event modal state
  const [eventModalOpen, setEventModalOpen] = useState(false);
  const [editingEvent, setEditingEvent] = useState<EventItem | null>(null);
  const [evTitle, setEvTitle] = useState("");
  const [evStart, setEvStart] = useState("");
  const [evEnd, setEvEnd] = useState("");
  const [evLocation, setEvLocation] = useState("");
  const [evDescription, setEvDescription] = useState("");
  const [evPersonIds, setEvPersonIds] = useState<string[]>([]);

  const eventsQuery = useQuery({
    queryKey: ["events"],
    queryFn: () => api.listEvents(),
  });

  const peopleQuery = useQuery({
    queryKey: ["people"],
    queryFn: () => api.listPeople(),
  });

  const calendarStatusQuery = useQuery({
    queryKey: ["calendar-status"],
    queryFn: () => api.calendarStatus(),
  });

  const syncMutation = useMutation({
    mutationFn: () => api.triggerCalendarSync(),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["events"] }),
        queryClient.invalidateQueries({ queryKey: ["tasks"] }),
        queryClient.invalidateQueries({ queryKey: ["calendar-status"] }),
      ]);
    },
  });

  const saveEventMutation = useMutation({
    mutationFn: async (payload: Record<string, unknown>) => {
      if (editingEvent) {
        return api.updateEvent(editingEvent.id, payload);
      }
      return api.createEvent(payload);
    },
    onSuccess: async () => {
      setEventModalOpen(false);
      setEditingEvent(null);
      await queryClient.invalidateQueries({ queryKey: ["events"] });
    },
  });

  const deleteEventMutation = useMutation({
    mutationFn: (id: string) => api.deleteEvent(id),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["events"] });
    },
  });

  const openNewEvent = () => {
    const now = new Date();
    now.setMinutes(0, 0, 0);
    now.setHours(now.getHours() + 1);
    const end = new Date(now.getTime() + 60 * 60 * 1000);
    setEditingEvent(null);
    setEvTitle("");
    setEvStart(toDatetimeLocalValue(now.toISOString()));
    setEvEnd(toDatetimeLocalValue(end.toISOString()));
    setEvLocation("");
    setEvDescription("");
    setEvPersonIds([]);
    setEventModalOpen(true);
  };

  const openEditEvent = (ev: EventItem) => {
    setEditingEvent(ev);
    setEvTitle(ev.title);
    setEvStart(toDatetimeLocalValue(ev.start_at));
    setEvEnd(toDatetimeLocalValue(ev.end_at));
    setEvLocation(ev.location ?? "");
    setEvDescription(ev.description ?? "");
    setEvPersonIds(ev.people.map((link) => link.person_id));
    setEventModalOpen(true);
  };

  const togglePersonSelection = (personId: string) => {
    setEvPersonIds((prev) =>
      prev.includes(personId) ? prev.filter((id) => id !== personId) : [...prev, personId]
    );
  };

  const submitEvent = (e: FormEvent) => {
    e.preventDefault();
    saveEventMutation.mutate({
      title: evTitle.trim(),
      start_at: fromDatetimeLocalValue(evStart),
      end_at: fromDatetimeLocalValue(evEnd),
      location: evLocation.trim() || null,
      description: evDescription.trim() || null,
      people: evPersonIds.map((person_id) => ({ person_id, role: "participant" })),
    });
  };

  const allPeople = peopleQuery.data ?? [];
  const peopleById = new Map(allPeople.map((p) => [p.id, p]));

  const nowMs = Date.now();
  const allEvents = eventsQuery.data ?? [];
  const pastCount = allEvents.filter((ev) => new Date(ev.end_at).getTime() < nowMs).length;
  const visibleEvents = showPast
    ? allEvents
    : allEvents.filter((ev) => new Date(ev.end_at).getTime() >= nowMs);
  const calStatus = calendarStatusQuery.data;

  // Group chronologically by local calendar day
  const groupedDays: Array<{
    key: string;
    heading: string;
    isToday: boolean;
    isPastDay: boolean;
    events: EventItem[];
  }> = [];
  const daysByKey = new Map<string, (typeof groupedDays)[number]>();

  for (const ev of visibleEvents) {
    const group = formatAgendaDayGroupLocalized(ev.start_at);
    let bucket = daysByKey.get(group.key);
    if (!bucket) {
      bucket = { ...group, events: [] };
      daysByKey.set(group.key, bucket);
      groupedDays.push(bucket);
    }
    bucket.events.push(ev);
  }

  const renderSyncIndicator = (syncStatus: EventItem["sync_status"]) => {
    if (!syncStatus) return null;
    if (syncStatus === "synced") {
      return (
        <span className="inline-flex items-center gap-1.5 text-xs text-[var(--mimir-muted)]">
          <span className="h-1.5 w-1.5 rounded-full bg-[var(--mimir-success)]" />
          <span>{t("common_syncOk")}</span>
        </span>
      );
    }
    if (syncStatus === "pending_push" || syncStatus === "pending_delete") {
      return (
        <span className="inline-flex items-center gap-1.5 text-xs text-[var(--mimir-warning)]">
          <span className="h-1.5 w-1.5 rounded-full bg-[var(--mimir-warning)]" />
          <span>{t("common_pending")}</span>
        </span>
      );
    }
    if (syncStatus === "error") {
      return (
        <span className="inline-flex items-center gap-1.5 text-xs text-[var(--mimir-danger)]">
          <span className="h-1.5 w-1.5 rounded-full bg-[var(--mimir-danger)]" />
          <span>{t("common_syncError")}</span>
        </span>
      );
    }
    return null;
  };

  const hasCalendarError = Boolean(calStatus?.last_error || (calStatus?.error_count ?? 0) > 0);

  return (
    <div className="space-y-6 pb-32 md:pb-6">
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div className="flex items-center gap-2.5">
          <Calendar className="h-5 w-5 text-[var(--mimir-accent)]" />
          <h1 className="font-display text-2xl font-normal tracking-tight sm:text-3xl">
            {t("agenda_title")}
          </h1>
        </div>

        {/* Thumb-First Dock on mobile; inline toolbar on md+ */}
        <div className="mimir-dock fixed inset-x-0 bottom-0 z-20 px-3.5 pt-2.5 md:static md:z-auto md:border-0 md:bg-transparent md:p-0 md:backdrop-blur-none">
          <div className="mx-auto flex max-w-5xl items-center justify-between gap-2 md:justify-end">
            {pastCount > 0 ? (
              <label className="inline-flex min-h-11 shrink-0 cursor-pointer items-center gap-2 rounded-xl border border-[var(--mimir-border)] bg-[var(--mimir-surface)] px-3 text-xs font-medium text-[var(--mimir-muted)] transition hover:border-[var(--mimir-accent)]/50">
                <input
                  type="checkbox"
                  checked={showPast}
                  onChange={(e) => setShowPast(e.target.checked)}
                  className="h-4 w-4 rounded"
                />
                <span>{t("agenda_showPastCount", { count: pastCount })}</span>
              </label>
            ) : null}

            {calStatus?.configured ? (
              <button
                type="button"
                onClick={() => syncMutation.mutate()}
                disabled={syncMutation.isPending}
                aria-label={t("agenda_syncNowAria")}
                className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl border border-[var(--mimir-border)] bg-[var(--mimir-surface)] px-3 text-xs font-semibold text-[var(--mimir-text)] transition hover:border-[var(--mimir-accent)] disabled:opacity-50"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 text-[var(--mimir-accent)] ${
                    syncMutation.isPending ? "animate-spin" : ""
                  }`}
                />
                <span>
                  {syncMutation.isPending ? (
                    t("agenda_syncing")
                  ) : (
                    <>
                      {t("agenda_syncNow")}
                      <span className="hidden sm:inline"> {t("agenda_syncNowSuffix")}</span>
                    </>
                  )}
                </span>
              </button>
            ) : null}

            <button
              type="button"
              onClick={openNewEvent}
              className="inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-xl bg-[var(--mimir-accent)] px-4 text-sm font-semibold text-[var(--mimir-accent-ink)] transition hover:bg-[var(--mimir-accent-hover)] md:flex-none"
            >
              <Plus className="h-4 w-4" />
              <span>{t("agenda_newEvent")}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Compact 1-line Google Calendar Sync Status Bar */}
      {calStatus ? (
        <section className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 rounded-2xl border border-[var(--mimir-border)] bg-[var(--mimir-surface)] px-4 py-2.5 text-xs">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="inline-flex items-center gap-2 font-medium text-[var(--mimir-text)]">
              <span
                className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                  !calStatus.configured
                    ? "bg-[var(--mimir-muted)]"
                    : hasCalendarError
                      ? "bg-[var(--mimir-danger)]"
                      : "bg-[var(--mimir-success)]"
                }`}
              />
              <span>
                {calStatus.configured
                  ? t("agenda_gcalConfigured", {
                      id: calStatus.calendar_id ?? t("agenda_gcalActiveFallback"),
                    })
                  : t("agenda_gcalNotConfigured")}
              </span>
            </span>

            <span className="font-tabular text-[var(--mimir-muted)]">
              {calStatus.configured
                ? calStatus.last_pull_at
                  ? t("agenda_lastPull", { date: formatDateTime(calStatus.last_pull_at, locale) })
                  : t("agenda_noPullYet")
                : calStatus.reason}
            </span>

            {calStatus.pending_count > 0 ? (
              <span className="font-tabular font-medium text-[var(--mimir-warning)]">
                {t("agenda_pendingPushCount", { count: calStatus.pending_count })}
              </span>
            ) : null}
          </div>

          <div className="flex items-center gap-3">
            {syncMutation.isSuccess ? (
              <span className="font-tabular text-[var(--mimir-success)]">
                +{syncMutation.data.pull.created} / ~{syncMutation.data.pull.updated} / -
                {syncMutation.data.pull.deleted}
              </span>
            ) : null}
            {syncMutation.isError ? (
              <span className="text-[var(--mimir-danger)]">
                {syncMutation.error instanceof Error
                  ? syncMutation.error.message
                  : t("common_syncError")}
              </span>
            ) : null}
          </div>
        </section>
      ) : null}

      {/* Editorial Timeline */}
      {eventsQuery.isLoading ? (
        <p className="text-sm text-[var(--mimir-muted)]">{t("agenda_loading")}</p>
      ) : visibleEvents.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[var(--mimir-border)] p-8 text-center text-sm text-[var(--mimir-muted)]">
          {pastCount > 0 ? t("agenda_emptyWithPast", { count: pastCount }) : t("agenda_emptyNone")}
        </div>
      ) : (
        <div className="space-y-8">
          {groupedDays.map((day) => (
            <section key={day.key}>
              <div className="mb-3.5 flex items-baseline justify-between gap-2">
                <h2
                  className={`font-display text-xl italic sm:text-2xl ${
                    day.isToday
                      ? "text-[var(--mimir-accent)]"
                      : day.isPastDay
                        ? "text-[var(--mimir-muted)]"
                        : "text-[var(--mimir-text)]"
                  }`}
                >
                  {day.heading}
                </h2>
                <span className="font-tabular text-xs text-[var(--mimir-muted)]">
                  {day.events.length}{" "}
                  {day.events.length === 1 ? t("agenda_eventSingular") : t("agenda_eventPlural")}
                </span>
              </div>

              <div className="relative ml-2 space-y-5 border-l border-[var(--mimir-border)] pl-5">
                {day.events.map((ev) => {
                  const isPast = new Date(ev.end_at).getTime() < nowMs;
                  const sameDay =
                    formatAgendaDayGroupLocalized(ev.start_at).key ===
                    formatAgendaDayGroupLocalized(ev.end_at).key;
                  const timeRange = sameDay
                    ? `${formatTime(ev.start_at, locale)} – ${formatTime(ev.end_at, locale)}`
                    : `${formatDateTime(ev.start_at, locale)} – ${formatDateTime(ev.end_at, locale)}`;

                  return (
                    <article
                      key={ev.id}
                      className={`relative border-b border-[var(--mimir-border-subtle)] pb-4 last:border-b-0 last:pb-0 ${
                        isPast ? "opacity-65" : ""
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        className={`absolute -left-[25px] top-1.5 h-2.5 w-2.5 rounded-full ring-4 ring-[var(--mimir-bg)] ${
                          isPast ? "bg-[var(--mimir-muted)]" : "bg-[var(--mimir-accent)]"
                        }`}
                      />

                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                            <span className="font-tabular text-xs font-medium text-[var(--mimir-text)]">
                              {timeRange}
                            </span>
                            <span className="text-xs text-[var(--mimir-muted)]">
                              {ev.source === "google_calendar"
                                ? t("agenda_sourceGcal")
                                : t("agenda_sourceApp")}
                            </span>
                            {renderSyncIndicator(ev.sync_status)}
                            {isPast ? (
                              <span className="text-xs text-[var(--mimir-muted)]">
                                · {t("common_past")}
                              </span>
                            ) : null}
                          </div>

                          <h3 className="mt-1 text-base font-semibold leading-snug text-[var(--mimir-text)]">
                            {ev.title}
                          </h3>

                          {ev.location ? (
                            <p className="mt-1 inline-flex items-center gap-1.5 text-xs text-[var(--mimir-muted)]">
                              <MapPin className="h-3.5 w-3.5 shrink-0 text-[var(--mimir-accent)]" />
                              <span>{ev.location}</span>
                            </p>
                          ) : null}

                          {ev.description ? (
                            <p className="mt-2 text-sm leading-relaxed text-[var(--mimir-muted)]">
                              {ev.description}
                            </p>
                          ) : null}

                          {ev.people.length > 0 ? (
                            <div className="mt-3 flex flex-wrap gap-1.5">
                              {ev.people.map((link) => {
                                const person = peopleById.get(link.person_id);
                                return (
                                  <button
                                    key={`${link.person_id}-${link.role}`}
                                    type="button"
                                    onClick={() => onOpenPerson(link.person_id)}
                                    className="inline-flex min-h-8 items-center gap-1.5 rounded-full border border-[var(--mimir-border)] bg-[var(--mimir-surface)] px-2.5 py-0.5 text-xs font-medium text-[var(--mimir-text)] transition hover:border-[var(--mimir-accent)] hover:text-[var(--mimir-accent)]"
                                  >
                                    <User className="h-3 w-3 text-[var(--mimir-accent)]" />
                                    <span>{person ? person.display_name : t("common_person")}</span>
                                  </button>
                                );
                              })}
                            </div>
                          ) : null}
                        </div>

                        <div className="flex shrink-0 items-center gap-0.5">
                          <button
                            type="button"
                            onClick={() => openEditEvent(ev)}
                            aria-label={t("common_editItemAria", { title: ev.title })}
                            className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl text-[var(--mimir-muted)] transition hover:bg-[var(--mimir-surface-2)] hover:text-[var(--mimir-text)]"
                          >
                            <Edit3 className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => deleteEventMutation.mutate(ev.id)}
                            aria-label={t("common_deleteItemAria", { title: ev.title })}
                            className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl text-[var(--mimir-muted)] transition hover:text-[var(--mimir-danger)]"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}

      {/* Event Modal */}
      <ModalDialog
        open={eventModalOpen}
        onClose={() => setEventModalOpen(false)}
        title={editingEvent ? t("agenda_editEvent") : t("agenda_newEvent")}
      >
        <form onSubmit={submitEvent} className="space-y-4">
          <div>
            <label htmlFor="ev-modal-title" className="mb-1 block text-sm font-medium">
              {t("inbox_titleLabel")}
            </label>
            <input
              id="ev-modal-title"
              type="text"
              required
              autoFocus
              value={evTitle}
              onChange={(e) => setEvTitle(e.target.value)}
              className="mimir-input min-h-12 w-full rounded-xl px-3"
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="ev-modal-start" className="mb-1 block text-sm font-medium">
                {t("inbox_startAt")}
              </label>
              <input
                id="ev-modal-start"
                type="datetime-local"
                required
                value={evStart}
                onChange={(e) => setEvStart(e.target.value)}
                className="mimir-input font-tabular min-h-12 w-full rounded-xl px-3"
              />
            </div>
            <div>
              <label htmlFor="ev-modal-end" className="mb-1 block text-sm font-medium">
                {t("inbox_endAt")}
              </label>
              <input
                id="ev-modal-end"
                type="datetime-local"
                required
                value={evEnd}
                onChange={(e) => setEvEnd(e.target.value)}
                className="mimir-input font-tabular min-h-12 w-full rounded-xl px-3"
              />
            </div>
          </div>
          <div>
            <label htmlFor="ev-modal-loc" className="mb-1 block text-sm font-medium">
              {t("inbox_location")}
            </label>
            <input
              id="ev-modal-loc"
              type="text"
              value={evLocation}
              onChange={(e) => setEvLocation(e.target.value)}
              className="mimir-input min-h-12 w-full rounded-xl px-3"
            />
          </div>
          {allPeople.length > 0 ? (
            <div>
              <span className="mb-1.5 block text-sm font-medium">{t("agenda_linkedPeople")}</span>
              <div className="flex flex-wrap gap-1.5">
                {allPeople.map((person) => {
                  const selected = evPersonIds.includes(person.id);
                  return (
                    <button
                      key={person.id}
                      type="button"
                      onClick={() => togglePersonSelection(person.id)}
                      className={`inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition ${
                        selected
                          ? "border-[var(--mimir-accent)] bg-[var(--mimir-accent)] text-[var(--mimir-accent-ink)]"
                          : "border-[var(--mimir-border)] bg-[var(--mimir-well)] text-[var(--mimir-muted)] hover:border-[var(--mimir-accent)]/50"
                      }`}
                    >
                      <User className="h-3 w-3" />
                      <span>{person.display_name}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}
          <div>
            <label htmlFor="ev-modal-desc" className="mb-1 block text-sm font-medium">
              {t("inbox_description")}
            </label>
            <textarea
              id="ev-modal-desc"
              rows={2}
              value={evDescription}
              onChange={(e) => setEvDescription(e.target.value)}
              className="mimir-input w-full rounded-xl p-3"
            />
          </div>
          <div className="flex justify-end gap-2.5">
            <button
              type="button"
              onClick={() => setEventModalOpen(false)}
              className="min-h-11 rounded-xl border border-[var(--mimir-border)] px-4 text-sm font-semibold hover:bg-[var(--mimir-surface-2)]"
            >
              {t("common_cancel")}
            </button>
            <button
              type="submit"
              disabled={saveEventMutation.isPending}
              className="min-h-11 rounded-xl bg-[var(--mimir-accent)] px-5 text-sm font-semibold text-[var(--mimir-accent-ink)] hover:bg-[var(--mimir-accent-hover)] disabled:opacity-50"
            >
              {t("common_save")}
            </button>
          </div>
        </form>
      </ModalDialog>
    </div>
  );
}
