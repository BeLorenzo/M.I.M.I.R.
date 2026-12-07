import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  Clock,
  Edit3,
  MapPin,
  Plus,
  RefreshCw,
  Trash2,
  User,
} from "lucide-react";
import { ModalDialog } from "../components/ModalDialog";
import { api } from "../lib/api";
import { formatDateTime, fromDatetimeLocalValue, toDatetimeLocalValue } from "../lib/format";
import type { EventItem } from "../types/api";

interface AgendaViewProps {
  onOpenPerson: (personId: string) => void;
}

export function AgendaView({ onOpenPerson }: AgendaViewProps) {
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

  const renderSyncPill = (syncStatus: EventItem["sync_status"]) => {
    if (!syncStatus) return null;
    if (syncStatus === "synced") {
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] font-medium text-emerald-500">
          <CheckCircle2 className="h-3 w-3" />
          <span>Sync OK</span>
        </span>
      );
    }
    if (syncStatus === "pending_push" || syncStatus === "pending_delete") {
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] font-medium text-amber-500">
          <Clock className="h-3 w-3" />
          <span>In attesa</span>
        </span>
      );
    }
    if (syncStatus === "error") {
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/15 px-2 py-0.5 text-[11px] font-medium text-rose-500">
          <AlertTriangle className="h-3 w-3" />
          <span>Errore sync</span>
        </span>
      );
    }
    return null;
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Calendar className="h-5 w-5 text-[var(--mimir-accent)]" />
          <h1 className="text-xl font-bold">Agenda Eventi</h1>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {pastCount > 0 ? (
            <label className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-xl border border-[var(--mimir-border)] bg-[var(--mimir-surface)] px-3 text-xs font-medium text-[var(--mimir-muted)]">
              <input
                type="checkbox"
                checked={showPast}
                onChange={(e) => setShowPast(e.target.checked)}
                className="h-4 w-4 rounded"
              />
              <span>Mostra passati ({pastCount})</span>
            </label>
          ) : null}

          <button
            type="button"
            onClick={openNewEvent}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-[var(--mimir-accent)] px-4 text-sm font-semibold text-white hover:bg-[var(--mimir-accent-hover)]"
          >
            <Plus className="h-4 w-4" />
            <span>Nuovo evento</span>
          </button>
        </div>
      </div>

      {/* Google Calendar Sync Bar */}
      {calStatus ? (
        <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--mimir-border)] bg-[var(--mimir-surface)] px-4 py-3 text-xs shadow-sm">
          <div className="flex flex-wrap items-center gap-2.5">
            {calStatus.configured ? (
              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 font-semibold ${
                  calStatus.last_error || calStatus.error_count > 0
                    ? "bg-rose-500/15 text-rose-500"
                    : "bg-emerald-500/15 text-emerald-500"
                }`}
              >
                {calStatus.last_error || calStatus.error_count > 0 ? (
                  <AlertTriangle className="h-3.5 w-3.5" />
                ) : (
                  <CheckCircle2 className="h-3.5 w-3.5" />
                )}
                <span>Google Calendar: {calStatus.calendar_id ?? "Attivo"}</span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-500/15 px-2.5 py-1 font-semibold text-[var(--mimir-muted)]">
                <Clock className="h-3.5 w-3.5" />
                <span>Google Calendar non configurato</span>
              </span>
            )}

            <span className="text-[var(--mimir-muted)]">
              {calStatus.configured
                ? calStatus.last_pull_at
                  ? `Ultimo pull: ${formatDateTime(calStatus.last_pull_at)}`
                  : "Nessun pull ancora eseguito"
                : calStatus.reason}
            </span>

            {calStatus.pending_count > 0 ? (
              <span className="rounded-full bg-amber-500/15 px-2 py-0.5 font-medium text-amber-500">
                {calStatus.pending_count} in coda push
              </span>
            ) : null}
          </div>

          <div className="flex items-center gap-2.5">
            {syncMutation.isSuccess ? (
              <span className="text-emerald-500">
                +{syncMutation.data.pull.created} / ~{syncMutation.data.pull.updated} / -
                {syncMutation.data.pull.deleted}
              </span>
            ) : null}
            {syncMutation.isError ? (
              <span className="text-rose-500">
                {syncMutation.error instanceof Error ? syncMutation.error.message : "Errore sync"}
              </span>
            ) : null}
            {calStatus.configured ? (
              <button
                type="button"
                onClick={() => syncMutation.mutate()}
                disabled={syncMutation.isPending}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-[var(--mimir-border)] bg-[var(--mimir-surface-2)] px-3 font-semibold hover:border-[var(--mimir-accent)] disabled:opacity-50"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${syncMutation.isPending ? "animate-spin" : ""}`}
                />
                <span>{syncMutation.isPending ? "Sincronizzo..." : "Sincronizza ora"}</span>
              </button>
            ) : null}
          </div>
        </section>
      ) : null}

      {eventsQuery.isLoading ? (
        <p className="text-sm text-[var(--mimir-muted)]">Caricamento eventi...</p>
      ) : visibleEvents.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[var(--mimir-border)] p-8 text-center text-sm text-[var(--mimir-muted)]">
          {pastCount > 0
            ? `Nessun evento in programma (${pastCount} passati nascosti).`
            : "Nessun evento in agenda."}
        </div>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {visibleEvents.map((ev) => {
            const isPast = new Date(ev.end_at).getTime() < nowMs;
            return (
              <article
                key={ev.id}
                className={`rounded-2xl border border-[var(--mimir-border)] bg-[var(--mimir-surface)] p-4 shadow-sm ${
                  isPast ? "opacity-65" : ""
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="font-semibold">{ev.title}</h2>
                      <span className="rounded-full bg-[var(--mimir-surface-2)] px-2 py-0.5 text-[11px] font-medium text-[var(--mimir-muted)]">
                        {ev.source === "google_calendar" ? "Google Calendar" : "App"}
                      </span>
                      {renderSyncPill(ev.sync_status)}
                      {isPast ? (
                        <span className="rounded-full bg-slate-500/15 px-2 py-0.5 text-[11px] font-semibold text-[var(--mimir-muted)]">
                          Passato
                        </span>
                      ) : null}
                    </div>

                    <p className="mt-1 text-xs text-[var(--mimir-muted)]">
                      {formatDateTime(ev.start_at)} → {formatDateTime(ev.end_at)}
                    </p>

                    {ev.location ? (
                      <p className="mt-1 inline-flex items-center gap-1 text-xs text-[var(--mimir-muted)]">
                        <MapPin className="h-3.5 w-3.5 shrink-0" />
                        <span>{ev.location}</span>
                      </p>
                    ) : null}

                    {ev.description ? (
                      <p className="mt-2 text-sm text-[var(--mimir-muted)]">{ev.description}</p>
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
                              className="inline-flex min-h-8 items-center gap-1.5 rounded-full border border-[var(--mimir-border)] bg-[var(--mimir-surface-2)] px-2.5 py-0.5 text-xs font-medium hover:border-[var(--mimir-accent)] hover:text-[var(--mimir-accent)]"
                            >
                              <User className="h-3 w-3 text-[var(--mimir-accent)]" />
                              <span>{person ? person.display_name : "Persona"}</span>
                            </button>
                          );
                        })}
                      </div>
                    ) : null}
                  </div>

                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      onClick={() => openEditEvent(ev)}
                      aria-label={`Modifica ${ev.title}`}
                      className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl text-[var(--mimir-muted)] hover:bg-[var(--mimir-surface-2)]"
                    >
                      <Edit3 className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteEventMutation.mutate(ev.id)}
                      aria-label={`Elimina ${ev.title}`}
                      className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl text-[var(--mimir-muted)] hover:text-rose-500"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Event Modal */}
      <ModalDialog
        open={eventModalOpen}
        onClose={() => setEventModalOpen(false)}
        title={editingEvent ? "Modifica Evento" : "Nuovo Evento"}
      >
        <form onSubmit={submitEvent} className="space-y-4">
          <div>
            <label htmlFor="ev-modal-title" className="mb-1 block text-sm font-medium">
              Titolo
            </label>
            <input
              id="ev-modal-title"
              type="text"
              required
              autoFocus
              value={evTitle}
              onChange={(e) => setEvTitle(e.target.value)}
              className="min-h-12 w-full rounded-xl border border-[var(--mimir-border)] bg-[var(--mimir-surface-2)] px-3"
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="ev-modal-start" className="mb-1 block text-sm font-medium">
                Inizio
              </label>
              <input
                id="ev-modal-start"
                type="datetime-local"
                required
                value={evStart}
                onChange={(e) => setEvStart(e.target.value)}
                className="min-h-12 w-full rounded-xl border border-[var(--mimir-border)] bg-[var(--mimir-surface-2)] px-3"
              />
            </div>
            <div>
              <label htmlFor="ev-modal-end" className="mb-1 block text-sm font-medium">
                Fine
              </label>
              <input
                id="ev-modal-end"
                type="datetime-local"
                required
                value={evEnd}
                onChange={(e) => setEvEnd(e.target.value)}
                className="min-h-12 w-full rounded-xl border border-[var(--mimir-border)] bg-[var(--mimir-surface-2)] px-3"
              />
            </div>
          </div>
          <div>
            <label htmlFor="ev-modal-loc" className="mb-1 block text-sm font-medium">
              Luogo
            </label>
            <input
              id="ev-modal-loc"
              type="text"
              value={evLocation}
              onChange={(e) => setEvLocation(e.target.value)}
              className="min-h-12 w-full rounded-xl border border-[var(--mimir-border)] bg-[var(--mimir-surface-2)] px-3"
            />
          </div>
          {allPeople.length > 0 ? (
            <div>
              <span className="mb-1.5 block text-sm font-medium">Persone collegate</span>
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
                          ? "border-[var(--mimir-accent)] bg-[var(--mimir-accent)] text-white"
                          : "border-[var(--mimir-border)] bg-[var(--mimir-surface-2)] text-[var(--mimir-muted)]"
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
              Descrizione
            </label>
            <textarea
              id="ev-modal-desc"
              rows={2}
              value={evDescription}
              onChange={(e) => setEvDescription(e.target.value)}
              className="w-full rounded-xl border border-[var(--mimir-border)] bg-[var(--mimir-surface-2)] p-3"
            />
          </div>
          <div className="flex justify-end gap-2.5">
            <button
              type="button"
              onClick={() => setEventModalOpen(false)}
              className="min-h-11 rounded-xl border border-[var(--mimir-border)] px-4 text-sm font-semibold"
            >
              Annulla
            </button>
            <button
              type="submit"
              disabled={saveEventMutation.isPending}
              className="min-h-11 rounded-xl bg-[var(--mimir-accent)] px-5 text-sm font-semibold text-white"
            >
              Salva
            </button>
          </div>
        </form>
      </ModalDialog>
    </div>
  );
}
