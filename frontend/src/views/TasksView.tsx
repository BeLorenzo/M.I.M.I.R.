import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarClock, CheckSquare, Edit3, Plus, Square, Trash2, User } from "lucide-react";
import { ModalDialog } from "../components/ModalDialog";
import { api } from "../lib/api";
import {
  formatTaskDue,
  fromDateInputValue,
  toDateInputValue,
  type TaskDueTone,
} from "../lib/format";
import type { ListGroup, TaskItem } from "../types/api";

const DUE_BADGE_CLASS: Record<TaskDueTone, string> = {
  overdue: "bg-rose-500/15 text-rose-500 font-semibold",
  soon: "bg-amber-500/15 text-amber-500 font-semibold",
  upcoming: "bg-[var(--mimir-surface-2)] text-[var(--mimir-text)] font-medium",
  muted: "bg-[var(--mimir-surface-2)] text-[var(--mimir-muted)]",
};

const LIST_GROUPS: Array<{ id: "all" | ListGroup; label: string }> = [
  { id: "all", label: "Tutti" },
  { id: "spesa", label: "Spesa" },
  { id: "casa", label: "Casa" },
  { id: "lavoro", label: "Lavoro" },
  { id: "generale", label: "Generale" },
];

interface TasksViewProps {
  onOpenPerson: (personId: string) => void;
}

export function TasksView({ onOpenPerson }: TasksViewProps) {
  const queryClient = useQueryClient();
  const [groupFilter, setGroupFilter] = useState<"all" | ListGroup>("all");
  const [showCompleted, setShowCompleted] = useState(false);

  // Quick Task add
  const [quickTitle, setQuickTitle] = useState("");
  const [quickGroup, setQuickGroup] = useState<ListGroup>("spesa");
  const [quickDueDate, setQuickDueDate] = useState("");

  // Task edit modal state
  const [editingTask, setEditingTask] = useState<TaskItem | null>(null);
  const [tTitle, setTTitle] = useState("");
  const [tGroup, setTGroup] = useState<ListGroup>("generale");
  const [tPriority, setTPriority] = useState(0);
  const [tPersonId, setTPersonId] = useState("");
  const [tDueDate, setTDueDate] = useState("");
  const [tInitialDueDate, setTInitialDueDate] = useState("");
  const [tNotes, setTNotes] = useState("");

  const tasksQuery = useQuery({
    queryKey: ["tasks"],
    queryFn: () => api.listTasks(),
  });

  const peopleQuery = useQuery({
    queryKey: ["people"],
    queryFn: () => api.listPeople(),
  });

  const createTaskMutation = useMutation({
    mutationFn: (payload: Record<string, unknown>) => api.createTask(payload),
    onSuccess: async () => {
      setQuickTitle("");
      setQuickDueDate("");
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

  const openEditTask = (t: TaskItem) => {
    const dueStr = toDateInputValue(t.due_at);
    setEditingTask(t);
    setTTitle(t.title);
    setTGroup(t.list_group);
    setTPriority(t.priority);
    setTPersonId(t.person_id ?? "");
    setTDueDate(dueStr);
    setTInitialDueDate(dueStr);
    setTNotes(t.notes ?? "");
  };

  const submitTaskEdit = (e: FormEvent) => {
    e.preventDefault();
    if (!editingTask) return;
    const nextDueAt =
      tDueDate === ""
        ? null
        : tDueDate === tInitialDueDate
          ? editingTask.due_at
          : fromDateInputValue(tDueDate);
    updateTaskMutation.mutate({
      id: editingTask.id,
      payload: {
        title: tTitle.trim(),
        list_group: tGroup,
        priority: tPriority,
        person_id: tPersonId || null,
        due_at: nextDueAt,
        notes: tNotes.trim() || null,
      },
    });
  };

  const allPeople = peopleQuery.data ?? [];
  const peopleById = new Map(allPeople.map((p) => [p.id, p]));

  const tasks = (tasksQuery.data ?? []).filter((t) => {
    if (groupFilter !== "all" && t.list_group !== groupFilter) return false;
    if (!showCompleted && t.is_completed) return false;
    return true;
  });

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <CheckSquare className="h-5 w-5 text-[var(--mimir-accent)]" />
          <h1 className="text-xl font-bold">Liste &amp; Task</h1>
        </div>
        <label className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-xl border border-[var(--mimir-border)] bg-[var(--mimir-surface)] px-3 text-xs font-medium text-[var(--mimir-muted)]">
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
            className={`min-h-10 rounded-xl px-3.5 text-xs font-semibold transition ${
              groupFilter === g.id
                ? "bg-[var(--mimir-accent)] text-white"
                : "border border-[var(--mimir-border)] bg-[var(--mimir-surface)] text-[var(--mimir-muted)]"
            }`}
          >
            {g.label}
          </button>
        ))}
      </div>

      {/* Quick Add Form (stacks cleanly on narrow mobile screens) */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!quickTitle.trim()) return;
          createTaskMutation.mutate({
            title: quickTitle.trim(),
            list_group: quickGroup,
            priority: 0,
            due_at: fromDateInputValue(quickDueDate),
          });
        }}
        className="flex flex-col gap-2 sm:flex-row"
      >
        <input
          type="text"
          aria-label="Nuovo task"
          placeholder="Aggiungi al volo (es. Compra il latte)..."
          value={quickTitle}
          onChange={(e) => setQuickTitle(e.target.value)}
          className="min-h-12 flex-1 rounded-xl border border-[var(--mimir-border)] bg-[var(--mimir-surface)] px-3.5 text-sm"
        />
        <div className="flex flex-wrap gap-2">
          <select
            aria-label="Lista destinazione"
            value={quickGroup}
            onChange={(e) => setQuickGroup(e.target.value as ListGroup)}
            className="min-h-12 flex-1 rounded-xl border border-[var(--mimir-border)] bg-[var(--mimir-surface)] px-3 text-sm sm:flex-none"
          >
            <option value="spesa">spesa</option>
            <option value="casa">casa</option>
            <option value="lavoro">lavoro</option>
            <option value="generale">generale</option>
          </select>
          <input
            type="date"
            aria-label="Scadenza task"
            title="Scadenza (entro il)"
            value={quickDueDate}
            onChange={(e) => setQuickDueDate(e.target.value)}
            className="min-h-12 rounded-xl border border-[var(--mimir-border)] bg-[var(--mimir-surface)] px-3 text-sm"
          />
          <button
            type="submit"
            disabled={createTaskMutation.isPending || !quickTitle.trim()}
            className="inline-flex min-h-12 items-center gap-1.5 rounded-xl bg-[var(--mimir-accent)] px-4 text-sm font-semibold text-white hover:bg-[var(--mimir-accent-hover)] disabled:opacity-50"
          >
            <Plus className="h-4 w-4" />
            <span>Aggiungi</span>
          </button>
        </div>
      </form>

      {/* Task List */}
      {tasksQuery.isLoading ? (
        <p className="text-sm text-[var(--mimir-muted)]">Caricamento task...</p>
      ) : tasks.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[var(--mimir-border)] p-8 text-center text-sm text-[var(--mimir-muted)]">
          Nessun task aperto in questa vista.
        </div>
      ) : (
        <ul className="space-y-2.5">
          {tasks.map((t) => {
            const linkedPerson = t.person_id ? peopleById.get(t.person_id) : undefined;
            const dueInfo = formatTaskDue(t.due_at, t.is_completed);
            return (
              <li
                key={t.id}
                className="flex items-start justify-between gap-2 rounded-2xl border border-[var(--mimir-border)] bg-[var(--mimir-surface)] px-3 py-3 shadow-sm"
              >
                <div className="flex min-w-0 flex-1 items-start gap-2.5">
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
                  <div className="min-w-0 flex-1 pt-1">
                    <p
                      className={`text-sm font-medium leading-snug ${
                        t.is_completed ? "text-[var(--mimir-muted)] line-through" : ""
                      }`}
                    >
                      {t.title}
                    </p>
                    {t.notes ? (
                      <p className="mt-1 text-xs text-[var(--mimir-muted)]">{t.notes}</p>
                    ) : null}
                    <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px] text-[var(--mimir-muted)]">
                      <span className="rounded bg-[var(--mimir-surface-2)] px-1.5 py-0.5 font-semibold uppercase">
                        {t.list_group}
                      </span>
                      {dueInfo ? (
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 ${DUE_BADGE_CLASS[dueInfo.tone]}`}
                        >
                          <CalendarClock className="h-3 w-3" />
                          <span>{dueInfo.label}</span>
                        </span>
                      ) : null}
                      {t.priority > 0 ? (
                        <span className="font-semibold text-amber-500">
                          {t.priority === 2 ? "Alta" : "Media"}
                        </span>
                      ) : null}
                      {t.person_id ? (
                        <button
                          type="button"
                          onClick={() => onOpenPerson(t.person_id!)}
                          className="inline-flex items-center gap-1 rounded-full border border-[var(--mimir-border)] bg-[var(--mimir-surface-2)] px-2 py-0.5 font-medium text-[var(--mimir-text)] hover:border-[var(--mimir-accent)] hover:text-[var(--mimir-accent)]"
                        >
                          <User className="h-3 w-3 text-[var(--mimir-accent)]" />
                          <span>{linkedPerson ? linkedPerson.display_name : "Persona"}</span>
                        </button>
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
            );
          })}
        </ul>
      )}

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
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="t-modal-person" className="mb-1 block text-sm font-medium">
                Persona collegata (opzionale)
              </label>
              <select
                id="t-modal-person"
                value={tPersonId}
                onChange={(e) => setTPersonId(e.target.value)}
                className="min-h-12 w-full rounded-xl border border-[var(--mimir-border)] bg-[var(--mimir-surface-2)] px-3"
              >
                <option value="">Nessuna persona</option>
                {allPeople.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.display_name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <div className="mb-1 flex items-center justify-between gap-2">
                <label htmlFor="t-modal-due" className="block text-sm font-medium">
                  Scadenza (entro il)
                </label>
                {tDueDate ? (
                  <button
                    type="button"
                    onClick={() => setTDueDate("")}
                    className="text-xs font-semibold text-rose-500 hover:underline"
                  >
                    Rimuovi
                  </button>
                ) : null}
              </div>
              <input
                id="t-modal-due"
                type="date"
                value={tDueDate}
                onChange={(e) => setTDueDate(e.target.value)}
                className="min-h-12 w-full rounded-xl border border-[var(--mimir-border)] bg-[var(--mimir-surface-2)] px-3"
              />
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
