import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarClock, CheckSquare, Edit3, Plus, Square, Trash2, User } from "lucide-react";
import { ModalDialog } from "../components/ModalDialog";
import { useI18n } from "../i18n/I18nContext";
import { api } from "../lib/api";
import { fromDateInputValue, toDateInputValue, type TaskDueTone } from "../lib/format";
import type { ListGroup, TaskItem } from "../types/api";

const DUE_TEXT_CLASS: Record<TaskDueTone, string> = {
  overdue: "text-[var(--mimir-danger)] font-semibold",
  soon: "text-[var(--mimir-warning)] font-semibold",
  upcoming: "text-[var(--mimir-text)] font-medium",
  muted: "text-[var(--mimir-muted)]",
};

const QUICK_GROUP_OPTIONS: ListGroup[] = ["groceries", "home", "work", "general"];
const FILTER_GROUPS: Array<"all" | ListGroup> = ["all", "groceries", "home", "work", "general"];

interface TasksViewProps {
  onOpenPerson: (personId: string) => void;
}

export function TasksView({ onOpenPerson }: TasksViewProps) {
  const { t, listGroupLabel, formatTaskDueLocalized } = useI18n();
  const queryClient = useQueryClient();
  const [groupFilter, setGroupFilter] = useState<"all" | ListGroup>("all");
  const [showCompleted, setShowCompleted] = useState(false);

  // Quick Task add
  const [quickTitle, setQuickTitle] = useState("");
  const [quickGroup, setQuickGroup] = useState<ListGroup>("groceries");
  const [quickDueDate, setQuickDueDate] = useState("");
  const [quickExpanded, setQuickExpanded] = useState(false);

  // Task edit modal state
  const [editingTask, setEditingTask] = useState<TaskItem | null>(null);
  const [tTitle, setTTitle] = useState("");
  const [tGroup, setTGroup] = useState<ListGroup>("general");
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
      setQuickExpanded(false);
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

  const openEditTask = (task: TaskItem) => {
    const dueStr = toDateInputValue(task.due_at);
    setEditingTask(task);
    setTTitle(task.title);
    setTGroup(task.list_group);
    setTPriority(task.priority);
    setTPersonId(task.person_id ?? "");
    setTDueDate(dueStr);
    setTInitialDueDate(dueStr);
    setTNotes(task.notes ?? "");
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

  const tasks = (tasksQuery.data ?? []).filter((task) => {
    if (groupFilter !== "all" && task.list_group !== groupFilter) return false;
    if (!showCompleted && task.is_completed) return false;
    return true;
  });

  const showQuickExtras = quickExpanded || quickTitle.trim().length > 0 || quickDueDate !== "";

  return (
    <div className="space-y-5 pb-32 md:pb-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <CheckSquare className="h-5 w-5 text-[var(--mimir-accent)]" />
          <h1 className="font-display text-2xl font-normal tracking-tight sm:text-3xl">
            {t("tasks_title")}
          </h1>
        </div>
        <label className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-xl border border-[var(--mimir-border)] bg-[var(--mimir-surface)] px-3 text-xs font-medium text-[var(--mimir-muted)] transition hover:border-[var(--mimir-accent)]/50">
          <input
            type="checkbox"
            checked={showCompleted}
            onChange={(e) => setShowCompleted(e.target.checked)}
            className="h-4 w-4 rounded"
          />
          <span>{t("tasks_showCompleted")}</span>
        </label>
      </div>

      {/* Hairline Group Tabs */}
      <div className="flex items-center gap-1 overflow-x-auto border-b border-[var(--mimir-border)]">
        {FILTER_GROUPS.map((grp) => {
          const active = groupFilter === grp;
          return (
            <button
              key={grp}
              type="button"
              onClick={() => setGroupFilter(grp)}
              className={`relative min-h-11 shrink-0 px-3.5 text-xs font-semibold transition-colors ${
                active
                  ? "text-[var(--mimir-accent)]"
                  : "text-[var(--mimir-muted)] hover:text-[var(--mimir-text)]"
              }`}
            >
              <span>{grp === "all" ? t("tasks_groupAll") : listGroupLabel(grp)}</span>
              {active ? (
                <span className="absolute inset-x-2 bottom-0 h-0.5 rounded-full bg-[var(--mimir-accent)]" />
              ) : null}
            </button>
          );
        })}
      </div>

      {/* Quick Add Form: Thumb-First Dock on mobile, inline row on md+ */}
      <div className="mimir-dock fixed inset-x-0 bottom-0 z-20 px-3.5 pt-2.5 md:static md:z-auto md:border-0 md:bg-transparent md:p-0 md:backdrop-blur-none">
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
          className="mx-auto flex max-w-5xl flex-wrap items-center gap-2 md:flex-nowrap"
        >
          {/* Collapsible extras above input on mobile; inline on md+ */}
          <div
            className={`${
              showQuickExtras ? "flex" : "hidden"
            } order-first w-full basis-full flex-wrap items-center justify-between gap-2 pb-1 md:order-2 md:flex md:w-auto md:basis-auto md:flex-nowrap md:pb-0`}
          >
            <div
              className="flex items-center gap-1 md:hidden"
              role="group"
              aria-label={t("tasks_quickListAria")}
            >
              {QUICK_GROUP_OPTIONS.map((grp) => (
                <button
                  key={grp}
                  type="button"
                  onClick={() => setQuickGroup(grp)}
                  className={`min-h-9 rounded-lg border px-2.5 text-xs font-medium transition ${
                    quickGroup === grp
                      ? "border-[var(--mimir-accent)]/50 bg-[var(--mimir-accent-soft)] text-[var(--mimir-accent)]"
                      : "border-[var(--mimir-border)] bg-[var(--mimir-well)] text-[var(--mimir-muted)]"
                  }`}
                >
                  {listGroupLabel(grp)}
                </button>
              ))}
            </div>

            <select
              aria-label={t("tasks_targetListAria")}
              value={quickGroup}
              onChange={(e) => setQuickGroup(e.target.value as ListGroup)}
              className="mimir-input hidden min-h-11 rounded-xl px-3 text-sm md:block"
            >
              {QUICK_GROUP_OPTIONS.map((grp) => (
                <option key={grp} value={grp}>
                  {listGroupLabel(grp)}
                </option>
              ))}
            </select>

            <input
              type="date"
              aria-label={t("tasks_dueDateAria")}
              title={t("tasks_dueDateTitle")}
              value={quickDueDate}
              onChange={(e) => setQuickDueDate(e.target.value)}
              className="mimir-input font-tabular min-h-9 flex-1 rounded-lg px-2.5 text-xs md:min-h-11 md:flex-none md:rounded-xl md:px-3 md:text-sm"
            />
          </div>

          <input
            type="text"
            aria-label={t("tasks_newTaskAria")}
            placeholder={t("tasks_newTaskPlaceholder")}
            value={quickTitle}
            onChange={(e) => setQuickTitle(e.target.value)}
            className="mimir-input order-1 min-h-11 min-w-0 flex-1 rounded-xl px-3.5 text-sm"
          />

          <button
            type="button"
            onClick={() => setQuickExpanded((prev) => !prev)}
            aria-expanded={showQuickExtras}
            aria-label={t("tasks_listDueOptionsAria")}
            className={`order-2 inline-flex min-h-11 shrink-0 items-center gap-1 rounded-xl border px-2.5 text-xs font-medium transition md:hidden ${
              showQuickExtras || quickDueDate
                ? "border-[var(--mimir-accent)]/50 bg-[var(--mimir-accent-soft)] text-[var(--mimir-accent)]"
                : "border-[var(--mimir-border)] bg-[var(--mimir-surface)] text-[var(--mimir-muted)]"
            }`}
          >
            <span>{listGroupLabel(quickGroup)}</span>
            {quickDueDate ? <CalendarClock className="h-3.5 w-3.5" /> : null}
          </button>

          <button
            type="submit"
            disabled={createTaskMutation.isPending || !quickTitle.trim()}
            aria-label={t("tasks_addTaskAria")}
            className="order-3 inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl bg-[var(--mimir-accent)] px-3.5 text-sm font-semibold text-[var(--mimir-accent-ink)] transition hover:bg-[var(--mimir-accent-hover)] disabled:opacity-50 md:px-4"
          >
            <Plus className="h-4 w-4" />
            <span className="hidden md:inline">{t("common_add")}</span>
          </button>
        </form>
      </div>

      {/* Task List */}
      {tasksQuery.isLoading ? (
        <p className="text-sm text-[var(--mimir-muted)]">{t("tasks_loading")}</p>
      ) : tasks.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[var(--mimir-border)] p-8 text-center text-sm text-[var(--mimir-muted)]">
          {t("tasks_empty")}
        </div>
      ) : (
        <ul className="divide-y divide-[var(--mimir-border-subtle)] rounded-2xl border border-[var(--mimir-border)] bg-[var(--mimir-surface)]">
          {tasks.map((task) => {
            const linkedPerson = task.person_id ? peopleById.get(task.person_id) : undefined;
            const dueInfo = formatTaskDueLocalized(task.due_at, task.is_completed);
            return (
              <li
                key={task.id}
                className="flex items-start justify-between gap-2 px-3.5 py-3.5"
              >
                <div className="flex min-w-0 flex-1 items-start gap-2.5">
                  <button
                    type="button"
                    aria-label={
                      task.is_completed
                        ? t("tasks_reopenAria", { title: task.title })
                        : t("tasks_completeAria", { title: task.title })
                    }
                    onClick={() =>
                      updateTaskMutation.mutate({
                        id: task.id,
                        payload: { is_completed: !task.is_completed },
                      })
                    }
                    className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-xl text-[var(--mimir-accent)] transition hover:bg-[var(--mimir-surface-2)]"
                  >
                    {task.is_completed ? (
                      <CheckSquare className="h-5 w-5" />
                    ) : (
                      <Square className="h-5 w-5 text-[var(--mimir-muted)]" />
                    )}
                  </button>
                  <div className="min-w-0 flex-1 pt-1">
                    <p
                      className={`text-sm font-medium leading-snug ${
                        task.is_completed ? "text-[var(--mimir-muted)] line-through" : ""
                      }`}
                    >
                      {task.title}
                    </p>
                    {task.notes ? (
                      <p className="mt-1 text-xs leading-relaxed text-[var(--mimir-muted)]">
                        {task.notes}
                      </p>
                    ) : null}
                    <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-[var(--mimir-muted)]">
                      <span className="font-tabular uppercase tracking-wider text-[var(--mimir-muted)]">
                        {listGroupLabel(task.list_group)}
                      </span>
                      {dueInfo ? (
                        <span
                          className={`font-tabular inline-flex items-center gap-1 ${DUE_TEXT_CLASS[dueInfo.tone]}`}
                        >
                          <CalendarClock className="h-3.5 w-3.5 shrink-0" />
                          <span>{dueInfo.label}</span>
                        </span>
                      ) : null}
                      {task.priority > 0 ? (
                        <span
                          className={`inline-flex items-center gap-1.5 font-semibold ${
                            task.priority === 2
                              ? "text-[var(--mimir-danger)]"
                              : "text-[var(--mimir-warning)]"
                          }`}
                        >
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${
                              task.priority === 2
                                ? "bg-[var(--mimir-danger)]"
                                : "bg-[var(--mimir-warning)]"
                            }`}
                          />
                          <span>
                            {task.priority === 2
                              ? t("tasks_priorityHigh")
                              : t("tasks_priorityMedium")}
                          </span>
                        </span>
                      ) : null}
                      {task.person_id ? (
                        <button
                          type="button"
                          onClick={() => onOpenPerson(task.person_id!)}
                          className="inline-flex min-h-7 items-center gap-1.5 rounded-full border border-[var(--mimir-border)] bg-[var(--mimir-well)] px-2.5 py-0.5 text-xs font-medium text-[var(--mimir-text)] transition hover:border-[var(--mimir-accent)] hover:text-[var(--mimir-accent)]"
                        >
                          <User className="h-3 w-3 text-[var(--mimir-accent)]" />
                          <span>{linkedPerson ? linkedPerson.display_name : t("common_person")}</span>
                        </button>
                      ) : null}
                    </div>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-0.5">
                  <button
                    type="button"
                    onClick={() => openEditTask(task)}
                    aria-label={t("common_editItemAria", { title: task.title })}
                    className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl text-[var(--mimir-muted)] transition hover:bg-[var(--mimir-surface-2)] hover:text-[var(--mimir-text)]"
                  >
                    <Edit3 className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => deleteTaskMutation.mutate(task.id)}
                    aria-label={t("common_deleteItemAria", { title: task.title })}
                    className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl text-[var(--mimir-muted)] transition hover:text-[var(--mimir-danger)]"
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
        title={t("tasks_editTask")}
      >
        <form onSubmit={submitTaskEdit} className="space-y-4">
          <div>
            <label htmlFor="t-modal-title" className="mb-1 block text-sm font-medium">
              {t("inbox_titleLabel")}
            </label>
            <input
              id="t-modal-title"
              type="text"
              required
              autoFocus
              value={tTitle}
              onChange={(e) => setTTitle(e.target.value)}
              className="mimir-input min-h-12 w-full rounded-xl px-3"
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="t-modal-grp" className="mb-1 block text-sm font-medium">
                {t("inbox_list")}
              </label>
              <select
                id="t-modal-grp"
                value={tGroup}
                onChange={(e) => setTGroup(e.target.value as ListGroup)}
                className="mimir-input min-h-12 w-full rounded-xl px-3"
              >
                {QUICK_GROUP_OPTIONS.map((grp) => (
                  <option key={grp} value={grp}>
                    {listGroupLabel(grp)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="t-modal-prio" className="mb-1 block text-sm font-medium">
                {t("tasks_priority")}
              </label>
              <select
                id="t-modal-prio"
                value={String(tPriority)}
                onChange={(e) => setTPriority(Number(e.target.value))}
                className="mimir-input min-h-12 w-full rounded-xl px-3"
              >
                <option value="0">{t("tasks_priorityNormal")}</option>
                <option value="1">{t("tasks_priorityMedium")}</option>
                <option value="2">{t("tasks_priorityHigh")}</option>
              </select>
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="t-modal-person" className="mb-1 block text-sm font-medium">
                {t("record_linkedPersonOptional")}
              </label>
              <select
                id="t-modal-person"
                value={tPersonId}
                onChange={(e) => setTPersonId(e.target.value)}
                className="mimir-input min-h-12 w-full rounded-xl px-3"
              >
                <option value="">{t("tasks_noPerson")}</option>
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
                  {t("tasks_dueByLabel")}
                </label>
                {tDueDate ? (
                  <button
                    type="button"
                    onClick={() => setTDueDate("")}
                    className="text-xs font-semibold text-[var(--mimir-danger)] hover:underline"
                  >
                    {t("common_remove")}
                  </button>
                ) : null}
              </div>
              <input
                id="t-modal-due"
                type="date"
                value={tDueDate}
                onChange={(e) => setTDueDate(e.target.value)}
                className="mimir-input font-tabular min-h-12 w-full rounded-xl px-3"
              />
            </div>
          </div>
          <div>
            <label htmlFor="t-modal-notes" className="mb-1 block text-sm font-medium">
              {t("inbox_notes")}
            </label>
            <textarea
              id="t-modal-notes"
              rows={2}
              value={tNotes}
              onChange={(e) => setTNotes(e.target.value)}
              className="mimir-input w-full rounded-xl p-3"
            />
          </div>
          <div className="flex justify-end gap-2.5">
            <button
              type="button"
              onClick={() => setEditingTask(null)}
              className="min-h-11 rounded-xl border border-[var(--mimir-border)] px-4 text-sm font-semibold hover:bg-[var(--mimir-surface-2)]"
            >
              {t("common_cancel")}
            </button>
            <button
              type="submit"
              disabled={updateTaskMutation.isPending}
              className="min-h-11 rounded-xl bg-[var(--mimir-accent)] px-5 text-sm font-semibold text-[var(--mimir-accent-ink)] hover:bg-[var(--mimir-accent-hover)] disabled:opacity-50"
            >
              {t("common_saveChanges")}
            </button>
          </div>
        </form>
      </ModalDialog>
    </div>
  );
}
