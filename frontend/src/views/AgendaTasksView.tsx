import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Calendar, CheckSquare, Edit3, MapPin, Plus, Square, Trash2 } from "lucide-react";
import { ModalDialog } from "../components/ModalDialog";
import { api } from "../lib/api";
import { formatDateTime, fromDatetimeLocalValue, toDatetimeLocalValue } from "../lib/format";
import type { EventItem, ListGroup, TaskItem } from "../types/api";

const LIST_GROUPS: Array<{ id: "all" | ListGroup; label: string }> = [
  { id: "all", label: "Tutti" },
  { id: "spesa", label: "Spesa" },
  { id: "casa", label: "Casa" },
  { id: "lavoro", label: "Lavoro" },
  { id: "generale", label: "Generale" },
];

export function AgendaTasksView() {
  const queryClient = useQueryClient();
  const [groupFilter, setGroupFilter] = useState<"all" | ListGroup>("all");
  const [showCompleted, setShowCompleted] = useState(false);

  // Quick Task add
  const [quickTitle, setQuickTitle] = useState("");
  const [quickGroup, setQuickGroup] = useState<ListGroup>("spesa");

  // Event modal state
  const [eventModalOpen, setEventModalOpen] = useState(false);
  const [editingEvent, setEditingEvent] = useState<EventItem | null>(null);
  const [evTitle, setEvTitle] = useState("");
  const [evStart, setEvStart] = useState("");
  const [evEnd, setEvEnd] = useState("");
  const [evLocation, setEvLocation] = useState("");
  const [evDescription, setEvDescription] = useState("");

  // Task edit modal state
  const [editingTask, setEditingTask] = useState<TaskItem | null>(null);
  const [tTitle, setTTitle] = useState("");
  const [tGroup, setTGroup] = useState<ListGroup>("generale");
  const [tPriority, setTPriority] = useState(0);
  const [tNotes, setTNotes] = useState("");

  const eventsQuery = useQuery({
    queryKey: ["events"],
    queryFn: () => api.listEvents(),
  });

  const tasksQuery = useQuery({
    queryKey: ["tasks"],
    queryFn: () => api.listTasks(),
  });

  const createTaskMutation = useMutation({
    mutationFn: (payload: Record<string, unknown>) => api.createTask(payload),
    onSuccess: async () => {
      setQuickTitle("");
      await queryClient.invalidateQueries({ queryKey: ["tasks"] });
    },
  });

  const updateTaskMutation = useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: Record<string, unknown> }) =>
      api.updateTask(id, payload),
    onSuccess: async () => {
      setEditingTask(null);
      await queryClient.invalidateQueries({ queryKey: ["tasks"] });
    },
  });

  const deleteTaskMutation = useMutation({
    mutationFn: (id: string) => api.deleteTask(id),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["tasks"] });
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
    setEventModalOpen(true);
  };

  const openEditEvent = (ev: EventItem) => {
    setEditingEvent(ev);
    setEvTitle(ev.title);
    setEvStart(toDatetimeLocalValue(ev.start_at));
    setEvEnd(toDatetimeLocalValue(ev.end_at));
    setEvLocation(ev.location ?? "");
    setEvDescription(ev.description ?? "");
    setEventModalOpen(true);
  };

  const submitEvent = (e: FormEvent) => {
    e.preventDefault();
    saveEventMutation.mutate({
      title: evTitle.trim(),
      start_at: fromDatetimeLocalValue(evStart),
      end_at: fromDatetimeLocalValue(evEnd),
      location: evLocation.trim() || null,
      description: evDescription.trim() || null,
    });
  };

  const openEditTask = (t: TaskItem) => {
    setEditingTask(t);
    setTTitle(t.title);
    setTGroup(t.list_group);
    setTPriority(t.priority);
    setTNotes(t.notes ?? "");
  };

  const submitTaskEdit = (e: FormEvent) => {
    e.preventDefault();
    if (!editingTask) return;
    updateTaskMutation.mutate({
      id: editingTask.id,
      payload: {
        title: tTitle.trim(),
        list_group: tGroup,
        priority: tPriority,
        notes: tNotes.trim() || null,
      },
    });
  };

  const events = eventsQuery.data ?? [];
  const tasks = (tasksQuery.data ?? []).filter((t) => {
    if (groupFilter !== "all" && t.list_group !== groupFilter) return false;
    if (!showCompleted && t.is_completed) return false;
    return true;
  });

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      {/* Agenda Eventi */}
      <section className="space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Calendar className="h-5 w-5 text-[var(--mimir-accent)]" />
            <h1 className="text-lg font-bold">Agenda Eventi</h1>
          </div>
          <button
            type="button"
            onClick={openNewEvent}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-[var(--mimir-accent)] px-3.5 text-sm font-semibold text-white hover:bg-[var(--mimir-accent-hover)]"
          >
            <Plus className="h-4 w-4" />
            <span>Nuovo evento</span>
          </button>
        </div>

        {eventsQuery.isLoading ? (
          <p className="text-sm text-[var(--mimir-muted)]">Caricamento eventi...</p>
        ) : events.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-[var(--mimir-border)] p-6 text-center text-sm text-[var(--mimir-muted)]">
            Nessun evento in agenda.
          </div>
        ) : (
          <div className="space-y-3">
            {events.map((ev) => (
              <article
                key={ev.id}
                className="rounded-2xl border border-[var(--mimir-border)] bg-[var(--mimir-surface)] p-4 shadow-sm"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="font-semibold">{ev.title}</h2>
                      <span className="rounded-full bg-[var(--mimir-surface-2)] px-2 py-0.5 text-[11px] font-medium text-[var(--mimir-muted)]">
                        {ev.source === "google_calendar" ? "Google Calendar" : "App"}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-[var(--mimir-muted)]">
                      {formatDateTime(ev.start_at)} → {formatDateTime(ev.end_at)}
                    </p>
                    {ev.location ? (
                      <p className="mt-1 inline-flex items-center gap-1 text-xs text-[var(--mimir-muted)]">
                        <MapPin className="h-3.5 w-3.5" />
                        <span>{ev.location}</span>
                      </p>
                    ) : null}
                    {ev.description ? (
                      <p className="mt-2 text-sm text-[var(--mimir-muted)]">{ev.description}</p>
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
            ))}
          </div>
        )}
      </section>

      {/* Liste & Task */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-bold">Liste &amp; Task</h2>
          <label className="inline-flex min-h-10 cursor-pointer items-center gap-2 text-xs font-medium text-[var(--mimir-muted)]">
            <input
              type="checkbox"
              checked={showCompleted}
              onChange={(e) => setShowCompleted(e.target.checked)}
              className="h-4 w-4 rounded"
            />
            <span>Mostra completati</span>
          </label>
        </div>

        {/* Group Pills */}
        <div className="flex flex-wrap gap-1.5">
          {LIST_GROUPS.map((g) => (
            <button
              key={g.id}
              type="button"
              onClick={() => setGroupFilter(g.id)}
              className={`min-h-10 rounded-xl px-3 text-xs font-semibold transition ${
                groupFilter === g.id
                  ? "bg-[var(--mimir-accent)] text-white"
                  : "border border-[var(--mimir-border)] bg-[var(--mimir-surface)] text-[var(--mimir-muted)]"
              }`}
            >
              {g.label}
            </button>
          ))}
        </div>

        {/* Quick Add Form */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!quickTitle.trim()) return;
            createTaskMutation.mutate({
              title: quickTitle.trim(),
              list_group: quickGroup,
              priority: 0,
            });
          }}
          className="flex flex-wrap gap-2"
        >
          <input
            type="text"
            aria-label="Nuovo task"
            placeholder="Aggiungi al volo (es. Compra il latte)..."
            value={quickTitle}
            onChange={(e) => setQuickTitle(e.target.value)}
            className="min-h-12 flex-1 rounded-xl border border-[var(--mimir-border)] bg-[var(--mimir-surface)] px-3.5 text-sm"
          />
          <select
            aria-label="Lista destinazione"
            value={quickGroup}
            onChange={(e) => setQuickGroup(e.target.value as ListGroup)}
            className="min-h-12 rounded-xl border border-[var(--mimir-border)] bg-[var(--mimir-surface)] px-3 text-sm"
          >
            <option value="spesa">spesa</option>
            <option value="casa">casa</option>
            <option value="lavoro">lavoro</option>
            <option value="generale">generale</option>
          </select>
          <button
            type="submit"
            disabled={createTaskMutation.isPending || !quickTitle.trim()}
            className="inline-flex min-h-12 items-center gap-1.5 rounded-xl bg-[var(--mimir-accent)] px-4 text-sm font-semibold text-white hover:bg-[var(--mimir-accent-hover)] disabled:opacity-50"
          >
            <Plus className="h-4 w-4" />
            <span>Aggiungi</span>
          </button>
        </form>

        {/* Task List */}
        {tasksQuery.isLoading ? (
          <p className="text-sm text-[var(--mimir-muted)]">Caricamento task...</p>
        ) : tasks.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-[var(--mimir-border)] p-6 text-center text-sm text-[var(--mimir-muted)]">
            Nessun task aperto in questa vista.
          </div>
        ) : (
          <ul className="space-y-2">
            {tasks.map((t) => (
              <li
                key={t.id}
                className="flex items-center justify-between gap-2 rounded-2xl border border-[var(--mimir-border)] bg-[var(--mimir-surface)] px-3 py-2.5"
              >
                <div className="flex min-w-0 flex-1 items-center gap-2.5">
                  <button
                    type="button"
                    aria-label={t.is_completed ? `Riapri ${t.title}` : `Completa ${t.title}`}
                    onClick={() =>
                      updateTaskMutation.mutate({
                        id: t.id,
                        payload: { is_completed: !t.is_completed },
                      })
                    }
                    className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-xl text-[var(--mimir-accent)] hover:bg-[var(--mimir-surface-2)]"
                  >
                    {t.is_completed ? (
                      <CheckSquare className="h-5 w-5" />
                    ) : (
                      <Square className="h-5 w-5 text-[var(--mimir-muted)]" />
                    )}
                  </button>
                  <div className="min-w-0">
                    <p
                      className={`truncate text-sm font-medium ${
                        t.is_completed ? "text-[var(--mimir-muted)] line-through" : ""
                      }`}
                    >
                      {t.title}
                    </p>
                    <div className="flex items-center gap-2 text-[11px] text-[var(--mimir-muted)]">
                      <span className="rounded bg-[var(--mimir-surface-2)] px-1.5 py-0.5 uppercase">
                        {t.list_group}
                      </span>
                      {t.priority > 0 ? (
                        <span className="font-semibold text-amber-500">
                          {t.priority === 2 ? "Alta" : "Media"}
                        </span>
                      ) : null}
                    </div>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    onClick={() => openEditTask(t)}
                    aria-label={`Modifica ${t.title}`}
                    className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl text-[var(--mimir-muted)] hover:bg-[var(--mimir-surface-2)]"
                  >
                    <Edit3 className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => deleteTaskMutation.mutate(t.id)}
                    aria-label={`Elimina ${t.title}`}
                    className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl text-[var(--mimir-muted)] hover:text-rose-500"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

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

      {/* Task Edit Modal */}
      <ModalDialog
        open={Boolean(editingTask)}
        onClose={() => setEditingTask(null)}
        title="Modifica Task"
      >
        <form onSubmit={submitTaskEdit} className="space-y-4">
          <div>
            <label htmlFor="t-modal-title" className="mb-1 block text-sm font-medium">
              Titolo
            </label>
            <input
              id="t-modal-title"
              type="text"
              required
              autoFocus
              value={tTitle}
              onChange={(e) => setTTitle(e.target.value)}
              className="min-h-12 w-full rounded-xl border border-[var(--mimir-border)] bg-[var(--mimir-surface-2)] px-3"
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="t-modal-grp" className="mb-1 block text-sm font-medium">
                Lista
              </label>
              <select
                id="t-modal-grp"
                value={tGroup}
                onChange={(e) => setTGroup(e.target.value as ListGroup)}
                className="min-h-12 w-full rounded-xl border border-[var(--mimir-border)] bg-[var(--mimir-surface-2)] px-3"
              >
                <option value="spesa">spesa</option>
                <option value="casa">casa</option>
                <option value="lavoro">lavoro</option>
                <option value="generale">generale</option>
              </select>
            </div>
            <div>
              <label htmlFor="t-modal-prio" className="mb-1 block text-sm font-medium">
                Priorità
              </label>
              <select
                id="t-modal-prio"
                value={String(tPriority)}
                onChange={(e) => setTPriority(Number(e.target.value))}
                className="min-h-12 w-full rounded-xl border border-[var(--mimir-border)] bg-[var(--mimir-surface-2)] px-3"
              >
                <option value="0">Normale</option>
                <option value="1">Media</option>
                <option value="2">Alta</option>
              </select>
            </div>
          </div>
          <div>
            <label htmlFor="t-modal-notes" className="mb-1 block text-sm font-medium">
              Note
            </label>
            <textarea
              id="t-modal-notes"
              rows={2}
              value={tNotes}
              onChange={(e) => setTNotes(e.target.value)}
              className="w-full rounded-xl border border-[var(--mimir-border)] bg-[var(--mimir-surface-2)] p-3"
            />
          </div>
          <div className="flex justify-end gap-2.5">
            <button
              type="button"
              onClick={() => setEditingTask(null)}
              className="min-h-11 rounded-xl border border-[var(--mimir-border)] px-4 text-sm font-semibold"
            >
              Annulla
            </button>
            <button
              type="submit"
              disabled={updateTaskMutation.isPending}
              className="min-h-11 rounded-xl bg-[var(--mimir-accent)] px-5 text-sm font-semibold text-white"
            >
              Salva modifiche
            </button>
          </div>
        </form>
      </ModalDialog>
    </div>
  );
}
