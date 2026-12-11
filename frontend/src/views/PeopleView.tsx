import { useEffect, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Archive,
  ArrowLeft,
  Calendar,
  CalendarClock,
  CheckSquare,
  Edit3,
  MapPin,
  Plus,
  Search,
  Square,
  StickyNote,
  Trash2,
  UserPlus,
  Users,
} from "lucide-react";
import { ModalDialog } from "../components/ModalDialog";
import { RecordCard } from "../components/RecordCard";
import { RecordModal } from "../components/RecordModal";
import { useI18n } from "../i18n/I18nContext";
import { api } from "../lib/api";
import { formatDateTime, type TaskDueTone } from "../lib/format";
import type { EventItem, Person, RecordItem, TaskItem } from "../types/api";

const TASK_DUE_TEXT_CLASS: Record<TaskDueTone, string> = {
  overdue: "text-[var(--mimir-danger)] font-semibold",
  soon: "text-[var(--mimir-warning)] font-semibold",
  upcoming: "text-[var(--mimir-text)] font-medium",
  muted: "text-[var(--mimir-muted)]",
};

type SentimentFilter = "all" | "disliked" | "neutral" | "top";

interface PeopleViewProps {
  focusedPersonId?: string | null;
  onClearFocusedPerson?: () => void;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function PeopleView({ focusedPersonId, onClearFocusedPerson }: PeopleViewProps) {
  const { locale, t, listGroupLabel, formatTaskDueLocalized } = useI18n();
  const queryClient = useQueryClient();
  const [searchQ, setSearchQ] = useState("");
  const [sentimentFilter, setSentimentFilter] = useState<SentimentFilter>("all");
  const [selectedPersonId, setSelectedPersonId] = useState<string | null>(
    focusedPersonId ?? null
  );

  // Person Modal
  const [personModalOpen, setPersonModalOpen] = useState(false);
  const [editingPerson, setEditingPerson] = useState<Person | null>(null);
  const [pName, setPName] = useState("");
  const [pAliases, setPAliases] = useState("");
  const [pRelation, setPRelation] = useState("");
  const [pSentiment, setPSentiment] = useState<string>("");
  const [pSentimentNote, setPSentimentNote] = useState("");
  const [pNotes, setPNotes] = useState("");

  // Add / Edit Record Modal
  const [recordModalOpen, setRecordModalOpen] = useState(false);
  const [editingRecord, setEditingRecord] = useState<RecordItem | null>(null);
  const [defaultRecordPersonId, setDefaultRecordPersonId] = useState<string>("");

  const sentimentMeta = (sentiment: number | null) => {
    if (sentiment === null || sentiment === undefined) {
      return {
        label: t("people_sentimentND"),
        dotCls: "bg-[var(--mimir-muted)]/50",
        textCls: "text-[var(--mimir-muted)]",
      };
    }
    if (sentiment <= -2) {
      return {
        label: t("people_sentimentMinus2"),
        dotCls: "bg-[var(--mimir-danger)]",
        textCls: "text-[var(--mimir-danger)]",
      };
    }
    if (sentiment === -1) {
      return {
        label: t("people_sentimentMinus1"),
        dotCls: "bg-[var(--mimir-warning)]",
        textCls: "text-[var(--mimir-warning)]",
      };
    }
    if (sentiment === 0) {
      return {
        label: t("people_sentiment0"),
        dotCls: "bg-[var(--mimir-muted)]",
        textCls: "text-[var(--mimir-muted)]",
      };
    }
    if (sentiment === 1) {
      return {
        label: t("people_sentimentPlus1"),
        dotCls: "bg-[var(--mimir-accent)]",
        textCls: "text-[var(--mimir-accent)]",
      };
    }
    return {
      label: t("people_sentimentPlus2"),
      dotCls: "bg-[var(--mimir-success)]",
      textCls: "text-[var(--mimir-success)]",
    };
  };

  useEffect(() => {
    if (focusedPersonId) {
      setSearchQ("");
      setSentimentFilter("all");
      setSelectedPersonId(focusedPersonId);
      onClearFocusedPerson?.();
    }
  }, [focusedPersonId, onClearFocusedPerson]);

  const allPeopleQuery = useQuery({
    queryKey: ["people"],
    queryFn: () => api.listPeople(),
  });

  const peopleQuery = useQuery({
    queryKey: ["people", searchQ, sentimentFilter],
    queryFn: () =>
      api.listPeople({
        q: searchQ.trim() || undefined,
        sentiment_max: sentimentFilter === "disliked" ? -1 : undefined,
        sentiment:
          sentimentFilter === "neutral" ? 0 : sentimentFilter === "top" ? 2 : undefined,
      }),
  });

  const people = peopleQuery.data ?? [];
  const allPeople = allPeopleQuery.data ?? people;
  const peopleById = new Map(allPeople.map((p) => [p.id, p]));
  const activePerson =
    people.find((p) => p.id === selectedPersonId) ??
    allPeople.find((p) => p.id === selectedPersonId) ??
    null;

  const personEventsQuery = useQuery({
    queryKey: ["events", "person", activePerson?.id],
    queryFn: () => api.listEvents({ person_id: activePerson!.id }),
    enabled: Boolean(activePerson),
  });

  const personTasksQuery = useQuery({
    queryKey: ["tasks", "person", activePerson?.id],
    queryFn: () => api.listTasks({ person_id: activePerson!.id }),
    enabled: Boolean(activePerson),
  });

  const timelineQuery = useQuery({
    queryKey: ["records", "person", activePerson?.id],
    queryFn: () => api.listRecords({ person_id: activePerson!.id }),
    enabled: Boolean(activePerson),
  });

  const savePersonMutation = useMutation({
    mutationFn: (payload: Partial<Person> & { display_name: string }) =>
      editingPerson
        ? api.updatePerson(editingPerson.id, payload)
        : api.createPerson(payload),
    onSuccess: async (saved) => {
      setPersonModalOpen(false);
      setEditingPerson(null);
      setSelectedPersonId(saved.id);
      await queryClient.invalidateQueries({ queryKey: ["people"] });
    },
  });

  const archivePersonMutation = useMutation({
    mutationFn: (id: string) => api.archivePerson(id),
    onSuccess: async () => {
      setSelectedPersonId(null);
      await queryClient.invalidateQueries({ queryKey: ["people"] });
    },
  });

  const toggleTaskMutation = useMutation({
    mutationFn: ({ id, is_completed }: { id: string; is_completed: boolean }) =>
      api.updateTask(id, { is_completed }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["tasks"] });
    },
  });

  const deleteTaskMutation = useMutation({
    mutationFn: (id: string) => api.deleteTask(id),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["tasks"] });
    },
  });

  const saveRecordMutation = useMutation({
    mutationFn: ({
      payload,
      editingId,
    }: {
      payload: Record<string, unknown>;
      editingId?: string;
    }) => (editingId ? api.updateRecord(editingId, payload) : api.createRecord(payload)),
    onSuccess: async () => {
      setRecordModalOpen(false);
      setEditingRecord(null);
      await queryClient.invalidateQueries({ queryKey: ["records"] });
    },
  });

  const deleteRecordMutation = useMutation({
    mutationFn: (id: string) => api.deleteRecord(id),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["records"] });
    },
  });

  const openNewPerson = () => {
    setEditingPerson(null);
    setPName("");
    setPAliases("");
    setPRelation("");
    setPSentiment("");
    setPSentimentNote("");
    setPNotes("");
    setPersonModalOpen(true);
  };

  const openEditPerson = (p: Person) => {
    setEditingPerson(p);
    setPName(p.display_name);
    setPAliases((p.aliases || []).join(", "));
    setPRelation(p.relation ?? "");
    setPSentiment(p.sentiment === null || p.sentiment === undefined ? "" : String(p.sentiment));
    setPSentimentNote(p.sentiment_note ?? "");
    setPNotes(p.notes ?? "");
    setPersonModalOpen(true);
  };

  const submitPerson = (e: FormEvent) => {
    e.preventDefault();
    savePersonMutation.mutate({
      display_name: pName.trim(),
      aliases: pAliases
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
      relation: pRelation.trim() || null,
      sentiment: pSentiment === "" ? null : Number(pSentiment),
      sentiment_note: pSentimentNote.trim() || null,
      notes: pNotes.trim() || null,
    });
  };

  const openNewRecord = (defaultPersonId?: string) => {
    setEditingRecord(null);
    setDefaultRecordPersonId(defaultPersonId ?? "");
    setRecordModalOpen(true);
  };

  const openEditRecord = (rec: RecordItem) => {
    setEditingRecord(rec);
    setDefaultRecordPersonId(rec.people[0]?.person_id ?? "");
    setRecordModalOpen(true);
  };

  const personEvents = personEventsQuery.data ?? [];
  const personTasks = personTasksQuery.data ?? [];
  const records = timelineQuery.data ?? [];
  const nowMs = Date.now();
  const activeSentiment = activePerson ? sentimentMeta(activePerson.sentiment) : null;

  return (
    <div className="space-y-5 pb-32 md:pb-6">
      <div className="flex items-center gap-2.5">
        <Users className="h-5 w-5 text-[var(--mimir-accent)]" />
        <h1 className="font-display text-2xl font-normal tracking-tight sm:text-3xl">
          {t("people_title")}
        </h1>
      </div>

      {/* Thumb-First Dock (Search + New person / New record) */}
      <div className="mimir-dock fixed inset-x-0 bottom-0 z-20 px-3.5 pt-2.5 md:static md:z-auto md:border-0 md:bg-transparent md:p-0 md:backdrop-blur-none">
        <div className="mx-auto flex max-w-5xl items-center gap-2 md:justify-between">
          <search
            className={`relative flex-1 md:max-w-sm ${
              activePerson ? "hidden lg:block" : "block"
            }`}
          >
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--mimir-muted)]" />
            <input
              type="search"
              aria-label={t("people_searchAria")}
              placeholder={t("people_searchPlaceholder")}
              value={searchQ}
              onChange={(e) => setSearchQ(e.target.value)}
              className="mimir-input min-h-11 w-full rounded-xl pl-10 pr-3.5 text-sm"
            />
          </search>

          <button
            type="button"
            onClick={openNewPerson}
            className={`${
              activePerson ? "hidden lg:inline-flex" : "inline-flex"
            } min-h-11 shrink-0 items-center gap-1.5 rounded-xl bg-[var(--mimir-accent)] px-3.5 text-sm font-semibold text-[var(--mimir-accent-ink)] transition hover:bg-[var(--mimir-accent-hover)] md:px-4`}
          >
            <UserPlus className="h-4 w-4" />
            <span>{t("people_newPerson")}</span>
          </button>

          {activePerson ? (
            <button
              type="button"
              onClick={() => openNewRecord(activePerson.id)}
              className="inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-xl bg-[var(--mimir-accent)] px-4 text-sm font-semibold text-[var(--mimir-accent-ink)] transition hover:bg-[var(--mimir-accent-hover)] lg:hidden"
            >
              <Plus className="h-4 w-4" />
              <span>{t("diary_newRecord")}</span>
            </button>
          ) : null}
        </div>
      </div>

      {/* Hairline Sentiment Tabs */}
      <div
        className={`${
          activePerson ? "hidden lg:flex" : "flex"
        } items-center gap-1 overflow-x-auto border-b border-[var(--mimir-border)]`}
      >
        {[
          { id: "all", label: t("people_filterAll") },
          { id: "disliked", label: t("people_filterDisliked") },
          { id: "neutral", label: t("people_filterNeutral") },
          { id: "top", label: t("people_filterTop") },
        ].map((f) => {
          const active = sentimentFilter === f.id;
          const isDanger = f.id === "disliked";
          return (
            <button
              key={f.id}
              type="button"
              onClick={() => setSentimentFilter(f.id as SentimentFilter)}
              className={`relative min-h-11 shrink-0 px-3.5 text-xs font-semibold transition-colors ${
                active
                  ? isDanger
                    ? "text-[var(--mimir-danger)]"
                    : "text-[var(--mimir-accent)]"
                  : "text-[var(--mimir-muted)] hover:text-[var(--mimir-text)]"
              }`}
            >
              <span>{f.label}</span>
              {active ? (
                <span
                  className={`absolute inset-x-2 bottom-0 h-0.5 rounded-full ${
                    isDanger ? "bg-[var(--mimir-danger)]" : "bg-[var(--mimir-accent)]"
                  }`}
                />
              ) : null}
            </button>
          );
        })}
      </div>

      <div className="grid gap-5 lg:grid-cols-12">
        {/* Directory List */}
        <div className={`min-w-0 lg:col-span-5 ${activePerson ? "hidden lg:block" : "block"}`}>
          {peopleQuery.isLoading ? (
            <p className="text-sm text-[var(--mimir-muted)]">{t("people_loading")}</p>
          ) : people.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[var(--mimir-border)] p-8 text-center text-sm text-[var(--mimir-muted)]">
              {t("people_empty")}
            </div>
          ) : (
            <div className="divide-y divide-[var(--mimir-border-subtle)] overflow-hidden rounded-2xl border border-[var(--mimir-border)] bg-[var(--mimir-surface)]">
              {people.map((person) => {
                const meta = sentimentMeta(person.sentiment);
                const selected = activePerson?.id === person.id;
                return (
                  <button
                    key={person.id}
                    type="button"
                    onClick={() => setSelectedPersonId(person.id)}
                    className={`flex min-h-16 w-full items-center justify-between gap-3 px-4 py-3 text-left transition ${
                      selected
                        ? "bg-[var(--mimir-accent-soft)]"
                        : "hover:bg-[var(--mimir-surface-2)]/60"
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <span
                        aria-hidden="true"
                        className={`font-display flex h-10 w-10 shrink-0 items-center justify-center rounded-full border text-sm ${
                          selected
                            ? "border-[var(--mimir-accent)] bg-[var(--mimir-accent)] text-[var(--mimir-accent-ink)]"
                            : "border-[var(--mimir-border)] bg-[var(--mimir-well)] text-[var(--mimir-accent)]"
                        }`}
                      >
                        {getInitials(person.display_name)}
                      </span>
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-[var(--mimir-text)]">
                          {person.display_name}
                        </p>
                        <p className="truncate text-xs text-[var(--mimir-muted)]">
                          {[person.relation, ...(person.aliases || [])]
                            .filter(Boolean)
                            .join(" · ") || t("people_noAliases")}
                        </p>
                      </div>
                    </div>

                    <span
                      className={`font-tabular inline-flex shrink-0 items-center gap-1.5 text-xs font-medium ${meta.textCls}`}
                    >
                      <span className={`h-1.5 w-1.5 rounded-full ${meta.dotCls}`} />
                      <span>{meta.label}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Person Hub: Events + Tasks + Timeline */}
        <div className={`lg:col-span-7 ${activePerson ? "block" : "hidden lg:block"}`}>
          {!activePerson ? (
            <div className="rounded-2xl border border-dashed border-[var(--mimir-border)] p-12 text-center text-sm text-[var(--mimir-muted)]">
              {t("people_selectPrompt")}
            </div>
          ) : (
            <div className="space-y-6 rounded-2xl border border-[var(--mimir-border)] bg-[var(--mimir-surface)] p-4 sm:p-6">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <button
                    type="button"
                    onClick={() => setSelectedPersonId(null)}
                    className="mb-3 inline-flex min-h-9 items-center gap-1.5 text-xs font-semibold text-[var(--mimir-accent)] hover:underline lg:hidden"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                    <span>{t("common_backToList")}</span>
                  </button>

                  <div className="flex items-start gap-3">
                    <span
                      aria-hidden="true"
                      className="font-display hidden h-12 w-12 shrink-0 items-center justify-center rounded-full border border-[var(--mimir-border)] bg-[var(--mimir-well)] text-lg text-[var(--mimir-accent)] sm:flex"
                    >
                      {getInitials(activePerson.display_name)}
                    </span>

                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                        <h2 className="font-display text-2xl font-normal tracking-tight sm:text-3xl">
                          {activePerson.display_name}
                        </h2>
                        {activeSentiment ? (
                          <span
                            className={`font-tabular inline-flex items-center gap-1.5 text-xs font-medium ${activeSentiment.textCls}`}
                          >
                            <span className={`h-1.5 w-1.5 rounded-full ${activeSentiment.dotCls}`} />
                            <span>{activeSentiment.label}</span>
                          </span>
                        ) : null}
                      </div>

                      {activePerson.relation ? (
                        <p className="mt-0.5 text-sm text-[var(--mimir-muted)]">
                          {activePerson.relation}
                        </p>
                      ) : null}

                      {activePerson.aliases.length > 0 ? (
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {activePerson.aliases.map((al) => (
                            <span
                              key={al}
                              className="rounded-full border border-[var(--mimir-border-subtle)] bg-[var(--mimir-well)] px-2.5 py-0.5 text-xs text-[var(--mimir-muted)]"
                            >
                              {al}
                            </span>
                          ))}
                        </div>
                      ) : null}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => openEditPerson(activePerson)}
                    aria-label={t("people_editPersonAria")}
                    className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl border border-[var(--mimir-border)] text-[var(--mimir-muted)] transition hover:bg-[var(--mimir-surface-2)] hover:text-[var(--mimir-text)]"
                  >
                    <Edit3 className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => archivePersonMutation.mutate(activePerson.id)}
                    aria-label={t("people_archivePersonAria")}
                    className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl border border-[var(--mimir-border)] text-[var(--mimir-danger)] transition hover:bg-[var(--mimir-danger-soft)]"
                  >
                    <Archive className="h-4 w-4" />
                  </button>
                </div>
              </div>

              {/* Flat Tonal Summary Stats Strip */}
              <div className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-xl bg-[var(--mimir-well)] px-3.5 py-2.5 text-xs">
                <span className="inline-flex items-center gap-1.5 font-medium text-[var(--mimir-text)]">
                  <Calendar className="h-3.5 w-3.5 text-[var(--mimir-accent)]" />
                  <span className="font-tabular">{personEvents.length}</span>
                  <span className="text-[var(--mimir-muted)]">{t("people_statEvents")}</span>
                </span>
                <span className="inline-flex items-center gap-1.5 font-medium text-[var(--mimir-text)]">
                  <CheckSquare className="h-3.5 w-3.5 text-[var(--mimir-accent)]" />
                  <span className="font-tabular">
                    {personTasks.filter((tk) => !tk.is_completed).length}
                  </span>
                  <span className="text-[var(--mimir-muted)]">{t("people_statOpenTasks")}</span>
                </span>
                <span className="inline-flex items-center gap-1.5 font-medium text-[var(--mimir-text)]">
                  <StickyNote className="h-3.5 w-3.5 text-[var(--mimir-accent)]" />
                  <span className="font-tabular">{records.length}</span>
                  <span className="text-[var(--mimir-muted)]">{t("people_statDiaryNotes")}</span>
                </span>
              </div>

              {activePerson.sentiment_note || activePerson.notes ? (
                <div className="space-y-1 rounded-r-xl border-l-2 border-[var(--mimir-accent)] bg-[var(--mimir-well)] px-4 py-3 text-sm">
                  {activePerson.sentiment_note ? (
                    <p className="font-medium text-[var(--mimir-warning)]">
                      {activePerson.sentiment_note}
                    </p>
                  ) : null}
                  {activePerson.notes ? (
                    <p className="leading-relaxed text-[var(--mimir-muted)]">
                      {activePerson.notes}
                    </p>
                  ) : null}
                </div>
              ) : null}

              {/* 1. Linked Events */}
              <section className="space-y-3 border-t border-[var(--mimir-border)] pt-5">
                <div className="flex items-center gap-2">
                  <Calendar className="h-4 w-4 text-[var(--mimir-accent)]" />
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--mimir-muted)]">
                    {t("people_linkedEventsTitle", { count: personEvents.length })}
                  </h3>
                </div>

                {personEventsQuery.isLoading ? (
                  <p className="text-sm text-[var(--mimir-muted)]">{t("people_loadingEvents")}</p>
                ) : personEvents.length === 0 ? (
                  <p className="text-xs text-[var(--mimir-muted)]">
                    {t("people_noLinkedEvents", { name: activePerson.display_name })}
                  </p>
                ) : (
                  <div className="divide-y divide-[var(--mimir-border-subtle)]">
                    {personEvents.map((ev: EventItem) => {
                      const isPast = new Date(ev.end_at).getTime() < nowMs;
                      const roleLabel =
                        ev.people.find((l) => l.person_id === activePerson.id)?.role ?? null;
                      return (
                        <div
                          key={ev.id}
                          className={`py-3 first:pt-0 last:pb-0 ${isPast ? "opacity-65" : ""}`}
                        >
                          <div className="flex flex-wrap items-baseline justify-between gap-2">
                            <p className="font-semibold text-[var(--mimir-text)]">{ev.title}</p>
                            <div className="flex items-center gap-2 text-xs text-[var(--mimir-muted)]">
                              {roleLabel ? (
                                <span className="font-tabular">{roleLabel}</span>
                              ) : null}
                              {isPast ? <span>· {t("common_past")}</span> : null}
                            </div>
                          </div>
                          <p className="font-tabular mt-1 text-xs text-[var(--mimir-muted)]">
                            {formatDateTime(ev.start_at, locale)} – {formatDateTime(ev.end_at, locale)}
                          </p>
                          {ev.location ? (
                            <p className="mt-1 inline-flex items-center gap-1 text-xs text-[var(--mimir-muted)]">
                              <MapPin className="h-3.5 w-3.5 text-[var(--mimir-accent)]" />
                              <span>{ev.location}</span>
                            </p>
                          ) : null}
                          {ev.description ? (
                            <p className="mt-1 text-xs leading-relaxed text-[var(--mimir-muted)]">
                              {ev.description}
                            </p>
                          ) : null}
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>

              {/* 2. Linked Tasks */}
              <section className="space-y-3 border-t border-[var(--mimir-border)] pt-5">
                <div className="flex items-center gap-2">
                  <CheckSquare className="h-4 w-4 text-[var(--mimir-accent)]" />
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--mimir-muted)]">
                    {t("people_linkedTasksTitle", { count: personTasks.length })}
                  </h3>
                </div>

                {personTasksQuery.isLoading ? (
                  <p className="text-sm text-[var(--mimir-muted)]">{t("people_loadingTasks")}</p>
                ) : personTasks.length === 0 ? (
                  <p className="text-xs text-[var(--mimir-muted)]">
                    {t("people_noLinkedTasks", { name: activePerson.display_name })}
                  </p>
                ) : (
                  <ul className="divide-y divide-[var(--mimir-border-subtle)]">
                    {personTasks.map((tk: TaskItem) => {
                      const dueInfo = formatTaskDueLocalized(tk.due_at, tk.is_completed);
                      return (
                        <li
                          key={tk.id}
                          className="flex items-center justify-between gap-2 py-2.5 first:pt-0 last:pb-0"
                        >
                          <div className="flex min-w-0 flex-1 items-center gap-2">
                            <button
                              type="button"
                              aria-label={
                                tk.is_completed
                                  ? t("tasks_reopenAria", { title: tk.title })
                                  : t("tasks_completeAria", { title: tk.title })
                              }
                              onClick={() =>
                                toggleTaskMutation.mutate({
                                  id: tk.id,
                                  is_completed: !tk.is_completed,
                                })
                              }
                              className="inline-flex min-h-10 min-w-10 shrink-0 items-center justify-center rounded-lg text-[var(--mimir-accent)] transition hover:bg-[var(--mimir-surface-2)]"
                            >
                              {tk.is_completed ? (
                                <CheckSquare className="h-4 w-4" />
                              ) : (
                                <Square className="h-4 w-4 text-[var(--mimir-muted)]" />
                              )}
                            </button>
                            <div className="min-w-0 flex-1">
                              <p
                                className={`text-sm font-medium ${
                                  tk.is_completed ? "text-[var(--mimir-muted)] line-through" : ""
                                }`}
                              >
                                {tk.title}
                              </p>
                              <div className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[var(--mimir-muted)]">
                                <span className="font-tabular uppercase tracking-wider">
                                  {listGroupLabel(tk.list_group)}
                                </span>
                                {dueInfo ? (
                                  <span
                                    className={`font-tabular inline-flex items-center gap-1 ${TASK_DUE_TEXT_CLASS[dueInfo.tone]}`}
                                  >
                                    <CalendarClock className="h-3 w-3" />
                                    <span>{dueInfo.label}</span>
                                  </span>
                                ) : null}
                                {tk.priority > 0 ? (
                                  <span
                                    className={`font-semibold ${
                                      tk.priority === 2
                                        ? "text-[var(--mimir-danger)]"
                                        : "text-[var(--mimir-warning)]"
                                    }`}
                                  >
                                    {tk.priority === 2
                                      ? t("tasks_priorityHigh")
                                      : t("tasks_priorityMedium")}
                                  </span>
                                ) : null}
                              </div>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => deleteTaskMutation.mutate(tk.id)}
                            aria-label={t("common_deleteItemAria", { title: tk.title })}
                            className="inline-flex min-h-10 min-w-10 shrink-0 items-center justify-center rounded-lg text-[var(--mimir-muted)] transition hover:text-[var(--mimir-danger)]"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>

              {/* 3. Timeline Diary, Gifts & Rants */}
              <section className="space-y-3 border-t border-[var(--mimir-border)] pt-5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--mimir-muted)]">
                    {t("people_timelineTitle", { count: records.length })}
                  </h3>
                  <button
                    type="button"
                    onClick={() => openNewRecord(activePerson.id)}
                    className="hidden min-h-10 items-center gap-1.5 rounded-xl border border-[var(--mimir-border)] bg-[var(--mimir-well)] px-3 text-xs font-semibold text-[var(--mimir-text)] transition hover:border-[var(--mimir-accent)] lg:inline-flex"
                  >
                    <Plus className="h-3.5 w-3.5 text-[var(--mimir-accent)]" />
                    <span>{t("common_add")}</span>
                  </button>
                </div>

                {timelineQuery.isLoading ? (
                  <p className="text-sm text-[var(--mimir-muted)]">{t("people_loadingTimeline")}</p>
                ) : records.length === 0 ? (
                  <p className="text-xs text-[var(--mimir-muted)]">{t("people_noTimeline")}</p>
                ) : (
                  <div className="space-y-3">
                    {records.map((rec: RecordItem) => (
                      <RecordCard
                        key={rec.id}
                        rec={rec}
                        peopleById={peopleById}
                        onEdit={openEditRecord}
                        onDelete={(id) => deleteRecordMutation.mutate(id)}
                      />
                    ))}
                  </div>
                )}
              </section>
            </div>
          )}
        </div>
      </div>

      {/* Person Modal */}
      <ModalDialog
        open={personModalOpen}
        onClose={() => setPersonModalOpen(false)}
        title={editingPerson ? t("people_editPerson") : t("people_newPerson")}
      >
        <form onSubmit={submitPerson} className="space-y-4">
          <div>
            <label htmlFor="p-name" className="mb-1 block text-sm font-medium">
              {t("people_fullName")}
            </label>
            <input
              id="p-name"
              type="text"
              required
              autoFocus
              value={pName}
              onChange={(e) => setPName(e.target.value)}
              className="mimir-input min-h-12 w-full rounded-xl px-3"
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="p-aliases" className="mb-1 block text-sm font-medium">
                {t("people_aliasesLabel")}
              </label>
              <input
                id="p-aliases"
                type="text"
                placeholder={t("inbox_aliasesPlaceholder")}
                value={pAliases}
                onChange={(e) => setPAliases(e.target.value)}
                className="mimir-input min-h-12 w-full rounded-xl px-3"
              />
            </div>
            <div>
              <label htmlFor="p-relation" className="mb-1 block text-sm font-medium">
                {t("inbox_relation")}
              </label>
              <input
                id="p-relation"
                type="text"
                placeholder={t("people_relationPlaceholder")}
                value={pRelation}
                onChange={(e) => setPRelation(e.target.value)}
                className="mimir-input min-h-12 w-full rounded-xl px-3"
              />
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="p-sentiment" className="mb-1 block text-sm font-medium">
                {t("people_sentimentLabel")}
              </label>
              <select
                id="p-sentiment"
                value={pSentiment}
                onChange={(e) => setPSentiment(e.target.value)}
                className="mimir-input min-h-12 w-full rounded-xl px-3"
              >
                <option value="">{t("inbox_sentimentUnset")}</option>
                <option value="-2">{t("people_sentimentMinus2")}</option>
                <option value="-1">{t("people_sentimentMinus1")}</option>
                <option value="0">{t("people_sentiment0")}</option>
                <option value="1">{t("people_sentimentPlus1")}</option>
                <option value="2">{t("people_sentimentPlus2")}</option>
              </select>
            </div>
            <div>
              <label htmlFor="p-sent-note" className="mb-1 block text-sm font-medium">
                {t("people_sentimentReason")}
              </label>
              <input
                id="p-sent-note"
                type="text"
                value={pSentimentNote}
                onChange={(e) => setPSentimentNote(e.target.value)}
                className="mimir-input min-h-12 w-full rounded-xl px-3"
              />
            </div>
          </div>
          <div>
            <label htmlFor="p-notes" className="mb-1 block text-sm font-medium">
              {t("people_generalNotes")}
            </label>
            <textarea
              id="p-notes"
              rows={2}
              value={pNotes}
              onChange={(e) => setPNotes(e.target.value)}
              className="mimir-input w-full rounded-xl p-3"
            />
          </div>
          <div className="flex justify-end gap-2.5">
            <button
              type="button"
              onClick={() => setPersonModalOpen(false)}
              className="min-h-11 rounded-xl border border-[var(--mimir-border)] px-4 text-sm font-semibold hover:bg-[var(--mimir-surface-2)]"
            >
              {t("common_cancel")}
            </button>
            <button
              type="submit"
              disabled={savePersonMutation.isPending}
              className="min-h-11 rounded-xl bg-[var(--mimir-accent)] px-5 text-sm font-semibold text-[var(--mimir-accent-ink)] hover:bg-[var(--mimir-accent-hover)] disabled:opacity-50"
            >
              {t("common_save")}
            </button>
          </div>
        </form>
      </ModalDialog>

      {/* Add / Edit Record Modal */}
      <RecordModal
        open={recordModalOpen}
        onClose={() => {
          setRecordModalOpen(false);
          setEditingRecord(null);
        }}
        editingRecord={editingRecord}
        defaultPersonId={defaultRecordPersonId}
        allPeople={allPeople}
        isPending={saveRecordMutation.isPending}
        onSave={(payload, editingId) => saveRecordMutation.mutate({ payload, editingId })}
        idPrefix="people-rec"
      />
    </div>
  );
}
