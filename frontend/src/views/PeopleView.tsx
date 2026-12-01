import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Archive,
  ArrowLeft,
  Edit3,
  Flame,
  Gift,
  Plus,
  Search,
  StickyNote,
  Trash2,
  UserPlus,
  Users,
} from "lucide-react";
import { ModalDialog } from "../components/ModalDialog";
import { api } from "../lib/api";
import { formatDate } from "../lib/format";
import type { Person, RecordItem } from "../types/api";

type SentimentFilter = "all" | "sul_cazzo" | "neutral" | "top";

function sentimentBadge(sentiment: number | null) {
  if (sentiment === null || sentiment === undefined) {
    return { label: "N/D", cls: "bg-slate-500/15 text-slate-400" };
  }
  if (sentiment <= -2) return { label: "-2 Sul cazzo", cls: "bg-rose-500/20 text-rose-400" };
  if (sentiment === -1) return { label: "-1 Freddo", cls: "bg-orange-500/20 text-orange-400" };
  if (sentiment === 0) return { label: "0 Neutro", cls: "bg-slate-500/15 text-slate-400" };
  if (sentiment === 1) return { label: "+1 Ok", cls: "bg-sky-500/20 text-sky-400" };
  return { label: "+2 Top", cls: "bg-emerald-500/20 text-emerald-400" };
}

export function PeopleView() {
  const queryClient = useQueryClient();
  const [searchQ, setSearchQ] = useState("");
  const [sentimentFilter, setSentimentFilter] = useState<SentimentFilter>("all");
  const [selectedPersonId, setSelectedPersonId] = useState<string | null>(null);

  // Person Modal
  const [personModalOpen, setPersonModalOpen] = useState(false);
  const [editingPerson, setEditingPerson] = useState<Person | null>(null);
  const [pName, setPName] = useState("");
  const [pAliases, setPAliases] = useState("");
  const [pRelation, setPRelation] = useState("");
  const [pSentiment, setPSentiment] = useState<string>("");
  const [pSentimentNote, setPSentimentNote] = useState("");
  const [pNotes, setPNotes] = useState("");

  // Add Record Modal
  const [recordModalOpen, setRecordModalOpen] = useState(false);
  const [rKind, setRKind] = useState("note");
  const [rTitle, setRTitle] = useState("");
  const [rSummary, setRSummary] = useState("");
  const [rDate, setRDate] = useState("");
  const [rAnger, setRAnger] = useState(3);
  const [rOccasion, setROccasion] = useState("");

  const peopleQuery = useQuery({
    queryKey: ["people", searchQ, sentimentFilter],
    queryFn: () =>
      api.listPeople({
        q: searchQ.trim() || undefined,
        sentiment_max: sentimentFilter === "sul_cazzo" ? -1 : undefined,
        sentiment:
          sentimentFilter === "neutral" ? 0 : sentimentFilter === "top" ? 2 : undefined,
      }),
  });

  const people = peopleQuery.data ?? [];
  const activePerson = people.find((p) => p.id === selectedPersonId) ?? null;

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

  const createRecordMutation = useMutation({
    mutationFn: (payload: Record<string, unknown>) => api.createRecord(payload),
    onSuccess: async () => {
      setRecordModalOpen(false);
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

  const openNewRecord = () => {
    setRKind("note");
    setRTitle("");
    setRSummary("");
    setRDate("");
    setRAnger(3);
    setROccasion("");
    setRecordModalOpen(true);
  };

  const submitRecord = (e: FormEvent) => {
    e.preventDefault();
    if (!activePerson) return;
    const attributes: Record<string, unknown> = {};
    if (rKind === "rant") {
      attributes.anger_level = rAnger;
    }
    if ((rKind === "gift_given" || rKind === "gift_idea") && rOccasion.trim()) {
      attributes.occasion = rOccasion.trim();
      attributes.item = rTitle.trim();
    }
    createRecordMutation.mutate({
      kind: rKind,
      title: rTitle.trim(),
      summary: rSummary.trim() || null,
      occurred_on: rDate || null,
      attributes,
      people: [
        {
          person_id: activePerson.id,
          role: rKind.startsWith("gift") ? "recipient" : "subject",
        },
      ],
    });
  };

  const records = timelineQuery.data ?? [];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Users className="h-5 w-5 text-[var(--mimir-accent)]" />
          <h1 className="text-xl font-bold">Persone &amp; Personal CRM</h1>
        </div>
        <button
          type="button"
          onClick={openNewPerson}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-[var(--mimir-accent)] px-4 text-sm font-semibold text-white hover:bg-[var(--mimir-accent-hover)]"
        >
          <UserPlus className="h-4 w-4" />
          <span>Nuova persona</span>
        </button>
      </div>

      {/* Filters */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <search className="relative flex-1 sm:max-w-sm">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--mimir-muted)]" />
          <input
            type="search"
            aria-label="Cerca persone"
            placeholder="Cerca nome, alias o note..."
            value={searchQ}
            onChange={(e) => setSearchQ(e.target.value)}
            className="min-h-11 w-full rounded-xl border border-[var(--mimir-border)] bg-[var(--mimir-surface)] pl-10 pr-3.5 text-sm"
          />
        </search>

        <div className="flex flex-wrap gap-1.5">
          {[
            { id: "all", label: "Tutti" },
            { id: "sul_cazzo", label: "Chi mi sta sul cazzo" },
            { id: "neutral", label: "Neutri" },
            { id: "top", label: "Top (+2)" },
          ].map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setSentimentFilter(f.id as SentimentFilter)}
              className={`min-h-10 rounded-xl px-3 text-xs font-semibold ${
                sentimentFilter === f.id
                  ? f.id === "sul_cazzo"
                    ? "bg-rose-600 text-white"
                    : "bg-[var(--mimir-accent)] text-white"
                  : "border border-[var(--mimir-border)] bg-[var(--mimir-surface)] text-[var(--mimir-muted)]"
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      <div className="grid gap-5 lg:grid-cols-12">
        {/* Directory List */}
        <div className={`space-y-2 lg:col-span-5 ${activePerson ? "hidden lg:block" : "block"}`}>
          {peopleQuery.isLoading ? (
            <p className="text-sm text-[var(--mimir-muted)]">Caricamento rubrica...</p>
          ) : people.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[var(--mimir-border)] p-8 text-center text-sm text-[var(--mimir-muted)]">
              Nessuna persona in rubrica.
            </div>
          ) : (
            people.map((person) => {
              const badge = sentimentBadge(person.sentiment);
              const selected = activePerson?.id === person.id;
              return (
                <button
                  key={person.id}
                  type="button"
                  onClick={() => setSelectedPersonId(person.id)}
                  className={`flex min-h-16 w-full items-center justify-between gap-3 rounded-2xl border p-3.5 text-left transition ${
                    selected
                      ? "border-[var(--mimir-accent)] bg-[var(--mimir-accent)]/10"
                      : "border-[var(--mimir-border)] bg-[var(--mimir-surface)] hover:bg-[var(--mimir-surface-2)]"
                  }`}
                >
                  <div className="min-w-0">
                    <p className="truncate font-semibold">{person.display_name}</p>
                    <p className="truncate text-xs text-[var(--mimir-muted)]">
                      {[person.relation, ...(person.aliases || [])].filter(Boolean).join(" · ") ||
                        "Nessun alias"}
                    </p>
                  </div>
                  <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold ${badge.cls}`}>
                    {badge.label}
                  </span>
                </button>
              );
            })
          )}
        </div>

        {/* Person Detail & Timeline */}
        <div className={`lg:col-span-7 ${activePerson ? "block" : "hidden lg:block"}`}>
          {!activePerson ? (
            <div className="rounded-2xl border border-dashed border-[var(--mimir-border)] p-12 text-center text-sm text-[var(--mimir-muted)]">
              Seleziona una persona per vedere regali, fatti e storico sfoghi.
            </div>
          ) : (
            <div className="space-y-4 rounded-2xl border border-[var(--mimir-border)] bg-[var(--mimir-surface)] p-5 shadow-sm">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <button
                    type="button"
                    onClick={() => setSelectedPersonId(null)}
                    className="mb-2 inline-flex items-center gap-1 text-xs font-semibold text-[var(--mimir-accent)] lg:hidden"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                    <span>Torna alla lista</span>
                  </button>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-xl font-bold">{activePerson.display_name}</h2>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                        sentimentBadge(activePerson.sentiment).cls
                      }`}
                    >
                      {sentimentBadge(activePerson.sentiment).label}
                    </span>
                  </div>
                  {activePerson.relation ? (
                    <p className="text-sm text-[var(--mimir-muted)]">{activePerson.relation}</p>
                  ) : null}
                  {activePerson.aliases.length > 0 ? (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {activePerson.aliases.map((al) => (
                        <span
                          key={al}
                          className="rounded-full bg-[var(--mimir-surface-2)] px-2.5 py-0.5 text-xs text-[var(--mimir-muted)]"
                        >
                          {al}
                        </span>
                      ))}
                    </div>
                  ) : null}
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => openEditPerson(activePerson)}
                    aria-label="Modifica persona"
                    className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl border border-[var(--mimir-border)] hover:bg-[var(--mimir-surface-2)]"
                  >
                    <Edit3 className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => archivePersonMutation.mutate(activePerson.id)}
                    aria-label="Archivia persona"
                    className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl border border-[var(--mimir-border)] text-rose-500 hover:bg-rose-500/10"
                  >
                    <Archive className="h-4 w-4" />
                  </button>
                </div>
              </div>

              {activePerson.sentiment_note || activePerson.notes ? (
                <div className="rounded-xl bg-[var(--mimir-surface-2)] p-3 text-sm">
                  {activePerson.sentiment_note ? (
                    <p className="font-medium text-amber-500">{activePerson.sentiment_note}</p>
                  ) : null}
                  {activePerson.notes ? (
                    <p className="text-[var(--mimir-muted)]">{activePerson.notes}</p>
                  ) : null}
                </div>
              ) : null}

              <div className="flex items-center justify-between border-t border-[var(--mimir-border)] pt-4">
                <h3 className="text-sm font-bold uppercase tracking-wide text-[var(--mimir-muted)]">
                  Timeline Regali, Sfoghi &amp; Fatti
                </h3>
                <button
                  type="button"
                  onClick={openNewRecord}
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-[var(--mimir-surface-2)] px-3 text-xs font-semibold hover:opacity-85"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Aggiungi</span>
                </button>
              </div>

              {timelineQuery.isLoading ? (
                <p className="text-sm text-[var(--mimir-muted)]">Caricamento timeline...</p>
              ) : records.length === 0 ? (
                <p className="text-sm text-[var(--mimir-muted)]">
                  Nessun episodio, regalo o nota salvata per questa persona.
                </p>
              ) : (
                <div className="space-y-3">
                  {records.map((rec: RecordItem) => {
                    const isGift = rec.kind === "gift_given" || rec.kind === "gift_idea";
                    const isRant = rec.kind === "rant";
                    const anger = Number(rec.attributes?.anger_level ?? 0);
                    const coolDown = rec.attributes?.cool_down_action
                      ? String(rec.attributes.cool_down_action)
                      : null;

                    return (
                      <div
                        key={rec.id}
                        className="rounded-xl border border-[var(--mimir-border)] bg-[var(--mimir-surface-2)] p-3.5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-2">
                            {isGift ? (
                              <Gift className="h-4 w-4 text-emerald-400" />
                            ) : isRant ? (
                              <Flame className="h-4 w-4 text-rose-500" />
                            ) : (
                              <StickyNote className="h-4 w-4 text-sky-400" />
                            )}
                            <span className="text-xs font-bold uppercase text-[var(--mimir-muted)]">
                              {rec.kind}
                            </span>
                            {rec.occurred_on ? (
                              <span className="text-xs text-[var(--mimir-muted)]">
                                · {formatDate(rec.occurred_on)}
                              </span>
                            ) : null}
                          </div>
                          <button
                            type="button"
                            onClick={() => deleteRecordMutation.mutate(rec.id)}
                            aria-label={`Elimina ${rec.title}`}
                            className="inline-flex min-h-9 min-w-9 items-center justify-center rounded-lg text-[var(--mimir-muted)] hover:text-rose-500"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>

                        <p className="mt-1 font-semibold">{rec.title}</p>
                        {rec.summary ? (
                          <p className="mt-1 text-sm text-[var(--mimir-muted)]">{rec.summary}</p>
                        ) : null}

                        {isRant && anger > 0 ? (
                          <div className="mt-2 space-y-1.5">
                            <div className="flex items-center gap-2 text-xs font-semibold text-rose-400">
                              <span>Livello rabbia: {anger}/5</span>
                              <div className="flex gap-1">
                                {[1, 2, 3, 4, 5].map((lvl) => (
                                  <span
                                    key={lvl}
                                    className={`h-2 w-4 rounded-sm ${
                                      lvl <= anger ? "bg-rose-500" : "bg-slate-600/40"
                                    }`}
                                  />
                                ))}
                              </div>
                            </div>
                            {coolDown ? (
                              <p className="rounded-lg bg-[var(--mimir-surface)] px-2.5 py-1.5 text-xs text-[var(--mimir-muted)]">
                                <strong>A mente fredda:</strong> {coolDown}
                              </p>
                            ) : null}
                          </div>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Person Modal */}
      <ModalDialog
        open={personModalOpen}
        onClose={() => setPersonModalOpen(false)}
        title={editingPerson ? "Modifica Persona" : "Nuova Persona"}
      >
        <form onSubmit={submitPerson} className="space-y-4">
          <div>
            <label htmlFor="p-name" className="mb-1 block text-sm font-medium">
              Nome completo
            </label>
            <input
              id="p-name"
              type="text"
              required
              autoFocus
              value={pName}
              onChange={(e) => setPName(e.target.value)}
              className="min-h-12 w-full rounded-xl border border-[var(--mimir-border)] bg-[var(--mimir-surface-2)] px-3"
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="p-aliases" className="mb-1 block text-sm font-medium">
                Alias (virgola)
              </label>
              <input
                id="p-aliases"
                type="text"
                placeholder="es. Mamma, Mia madre"
                value={pAliases}
                onChange={(e) => setPAliases(e.target.value)}
                className="min-h-12 w-full rounded-xl border border-[var(--mimir-border)] bg-[var(--mimir-surface-2)] px-3"
              />
            </div>
            <div>
              <label htmlFor="p-relation" className="mb-1 block text-sm font-medium">
                Relazione
              </label>
              <input
                id="p-relation"
                type="text"
                placeholder="es. madre, collega, amico"
                value={pRelation}
                onChange={(e) => setPRelation(e.target.value)}
                className="min-h-12 w-full rounded-xl border border-[var(--mimir-border)] bg-[var(--mimir-surface-2)] px-3"
              />
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="p-sentiment" className="mb-1 block text-sm font-medium">
                Sentiment
              </label>
              <select
                id="p-sentiment"
                value={pSentiment}
                onChange={(e) => setPSentiment(e.target.value)}
                className="min-h-12 w-full rounded-xl border border-[var(--mimir-border)] bg-[var(--mimir-surface-2)] px-3"
              >
                <option value="">Non impostato</option>
                <option value="-2">-2 (Sul cazzo)</option>
                <option value="-1">-1 (Freddo)</option>
                <option value="0">0 (Neutro)</option>
                <option value="1">+1 (Positivo)</option>
                <option value="2">+2 (Top)</option>
              </select>
            </div>
            <div>
              <label htmlFor="p-sent-note" className="mb-1 block text-sm font-medium">
                Motivo sentiment
              </label>
              <input
                id="p-sent-note"
                type="text"
                value={pSentimentNote}
                onChange={(e) => setPSentimentNote(e.target.value)}
                className="min-h-12 w-full rounded-xl border border-[var(--mimir-border)] bg-[var(--mimir-surface-2)] px-3"
              />
            </div>
          </div>
          <div>
            <label htmlFor="p-notes" className="mb-1 block text-sm font-medium">
              Note generali
            </label>
            <textarea
              id="p-notes"
              rows={2}
              value={pNotes}
              onChange={(e) => setPNotes(e.target.value)}
              className="w-full rounded-xl border border-[var(--mimir-border)] bg-[var(--mimir-surface-2)] p-3"
            />
          </div>
          <div className="flex justify-end gap-2.5">
            <button
              type="button"
              onClick={() => setPersonModalOpen(false)}
              className="min-h-11 rounded-xl border border-[var(--mimir-border)] px-4 text-sm font-semibold"
            >
              Annulla
            </button>
            <button
              type="submit"
              disabled={savePersonMutation.isPending}
              className="min-h-11 rounded-xl bg-[var(--mimir-accent)] px-5 text-sm font-semibold text-white"
            >
              Salva
            </button>
          </div>
        </form>
      </ModalDialog>

      {/* Add Record Modal */}
      <ModalDialog
        open={recordModalOpen}
        onClose={() => setRecordModalOpen(false)}
        title={`Nuovo record per ${activePerson?.display_name ?? ""}`}
      >
        <form onSubmit={submitRecord} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="rec-kind" className="mb-1 block text-sm font-medium">
                Tipo
              </label>
              <select
                id="rec-kind"
                value={rKind}
                onChange={(e) => setRKind(e.target.value)}
                className="min-h-12 w-full rounded-xl border border-[var(--mimir-border)] bg-[var(--mimir-surface-2)] px-3"
              >
                <option value="note">Nota</option>
                <option value="fact">Fatto</option>
                <option value="preference">Preferenza</option>
                <option value="gift_given">Regalo fatto</option>
                <option value="gift_idea">Idea regalo</option>
                <option value="rant">Sfogo (Rant)</option>
              </select>
            </div>
            <div>
              <label htmlFor="rec-date" className="mb-1 block text-sm font-medium">
                Data episodio/regalo
              </label>
              <input
                id="rec-date"
                type="date"
                value={rDate}
                onChange={(e) => setRDate(e.target.value)}
                className="min-h-12 w-full rounded-xl border border-[var(--mimir-border)] bg-[var(--mimir-surface-2)] px-3"
              />
            </div>
          </div>
          <div>
            <label htmlFor="rec-title" className="mb-1 block text-sm font-medium">
              Titolo
            </label>
            <input
              id="rec-title"
              type="text"
              required
              autoFocus
              value={rTitle}
              onChange={(e) => setRTitle(e.target.value)}
              className="min-h-12 w-full rounded-xl border border-[var(--mimir-border)] bg-[var(--mimir-surface-2)] px-3"
            />
          </div>
          {rKind === "rant" ? (
            <div>
              <label htmlFor="rec-anger" className="mb-1 block text-sm font-medium">
                Livello rabbia ({rAnger}/5)
              </label>
              <input
                id="rec-anger"
                type="range"
                min={1}
                max={5}
                value={rAnger}
                onChange={(e) => setRAnger(Number(e.target.value))}
                className="w-full"
              />
            </div>
          ) : null}
          {rKind.startsWith("gift") ? (
            <div>
              <label htmlFor="rec-occ" className="mb-1 block text-sm font-medium">
                Occasione (es. Compleanno, Natale)
              </label>
              <input
                id="rec-occ"
                type="text"
                value={rOccasion}
                onChange={(e) => setROccasion(e.target.value)}
                className="min-h-12 w-full rounded-xl border border-[var(--mimir-border)] bg-[var(--mimir-surface-2)] px-3"
              />
            </div>
          ) : null}
          <div>
            <label htmlFor="rec-summary" className="mb-1 block text-sm font-medium">
              Dettagli / Verbale
            </label>
            <textarea
              id="rec-summary"
              rows={2}
              value={rSummary}
              onChange={(e) => setRSummary(e.target.value)}
              className="w-full rounded-xl border border-[var(--mimir-border)] bg-[var(--mimir-surface-2)] p-3"
            />
          </div>
          <div className="flex justify-end gap-2.5">
            <button
              type="button"
              onClick={() => setRecordModalOpen(false)}
              className="min-h-11 rounded-xl border border-[var(--mimir-border)] px-4 text-sm font-semibold"
            >
              Annulla
            </button>
            <button
              type="submit"
              disabled={createRecordMutation.isPending}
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
