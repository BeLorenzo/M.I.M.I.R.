import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BookOpen, Plus } from "lucide-react";
import { ModalDialog } from "../components/ModalDialog";
import { RecordCard } from "../components/RecordCard";
import { api } from "../lib/api";

type DiaryFilter = "all" | "rant" | "gifts" | "facts" | "unlinked";

interface DiaryViewProps {
  onOpenPerson: (personId: string) => void;
}

export function DiaryView({ onOpenPerson }: DiaryViewProps) {
  const queryClient = useQueryClient();
  const [diaryFilter, setDiaryFilter] = useState<DiaryFilter>("all");

  // Add Record Modal
  const [recordModalOpen, setRecordModalOpen] = useState(false);
  const [rKind, setRKind] = useState("note");
  const [rPersonId, setRPersonId] = useState<string>("");
  const [rTitle, setRTitle] = useState("");
  const [rSummary, setRSummary] = useState("");
  const [rDate, setRDate] = useState("");
  const [rAnger, setRAnger] = useState(3);
  const [rOccasion, setROccasion] = useState("");

  const peopleQuery = useQuery({
    queryKey: ["people"],
    queryFn: () => api.listPeople(),
  });

  const recordsQuery = useQuery({
    queryKey: ["records", "all"],
    queryFn: () => api.listRecords(),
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

  const openNewRecord = () => {
    setRKind("note");
    setRPersonId("");
    setRTitle("");
    setRSummary("");
    setRDate("");
    setRAnger(3);
    setROccasion("");
    setRecordModalOpen(true);
  };

  const submitRecord = (e: FormEvent) => {
    e.preventDefault();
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
      people: rPersonId
        ? [
            {
              person_id: rPersonId,
              role: rKind.startsWith("gift") ? "recipient" : "subject",
            },
          ]
        : [],
    });
  };

  const allPeople = peopleQuery.data ?? [];
  const peopleById = new Map(allPeople.map((p) => [p.id, p]));

  const diaryRecords = (recordsQuery.data ?? []).filter((rec) => {
    if (diaryFilter === "rant") return rec.kind === "rant";
    if (diaryFilter === "gifts") return rec.kind === "gift_given" || rec.kind === "gift_idea";
    if (diaryFilter === "facts") return ["fact", "preference", "note"].includes(rec.kind);
    if (diaryFilter === "unlinked") return rec.people.length === 0;
    return true;
  });

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <BookOpen className="h-5 w-5 text-[var(--mimir-accent)]" />
          <h1 className="text-xl font-bold">Diario &amp; Sfoghi</h1>
        </div>

        <button
          type="button"
          onClick={openNewRecord}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-[var(--mimir-accent)] px-4 text-sm font-semibold text-white hover:bg-[var(--mimir-accent-hover)]"
        >
          <Plus className="h-4 w-4" />
          <span>Nuovo record</span>
        </button>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {[
          { id: "all", label: "Tutti" },
          { id: "rant", label: "Sfoghi (rant)" },
          { id: "gifts", label: "Regali" },
          { id: "facts", label: "Fatti & Note" },
          { id: "unlinked", label: "Senza persona" },
        ].map((chip) => (
          <button
            key={chip.id}
            type="button"
            onClick={() => setDiaryFilter(chip.id as DiaryFilter)}
            className={`min-h-10 rounded-xl px-3.5 text-xs font-semibold ${
              diaryFilter === chip.id
                ? "bg-[var(--mimir-accent)] text-white"
                : "border border-[var(--mimir-border)] bg-[var(--mimir-surface)] text-[var(--mimir-muted)]"
            }`}
          >
            {chip.label}
          </button>
        ))}
      </div>

      {recordsQuery.isLoading ? (
        <p className="text-sm text-[var(--mimir-muted)]">Caricamento diario...</p>
      ) : diaryRecords.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[var(--mimir-border)] p-10 text-center text-sm text-[var(--mimir-muted)]">
          Nessun record o sfogo trovato con questo filtro.
        </div>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {diaryRecords.map((rec) => (
            <RecordCard
              key={rec.id}
              rec={rec}
              peopleById={peopleById}
              onDelete={(id) => deleteRecordMutation.mutate(id)}
              showLinkedPeople
              onOpenPerson={onOpenPerson}
            />
          ))}
        </div>
      )}

      {/* Add Record Modal */}
      <ModalDialog
        open={recordModalOpen}
        onClose={() => setRecordModalOpen(false)}
        title={
          rPersonId && peopleById.has(rPersonId)
            ? `Nuovo record per ${peopleById.get(rPersonId)!.display_name}`
            : "Nuovo record / sfogo"
        }
      >
        <form onSubmit={submitRecord} className="space-y-4">
          <div>
            <label htmlFor="diary-rec-person" className="mb-1 block text-sm font-medium">
              Persona collegata (opzionale)
            </label>
            <select
              id="diary-rec-person"
              value={rPersonId}
              onChange={(e) => setRPersonId(e.target.value)}
              className="min-h-12 w-full rounded-xl border border-[var(--mimir-border)] bg-[var(--mimir-surface-2)] px-3"
            >
              <option value="">Nessuna persona (nota / sfogo generico)</option>
              {allPeople.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.display_name}
                </option>
              ))}
            </select>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="diary-rec-kind" className="mb-1 block text-sm font-medium">
                Tipo
              </label>
              <select
                id="diary-rec-kind"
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
              <label htmlFor="diary-rec-date" className="mb-1 block text-sm font-medium">
                Data episodio/regalo
              </label>
              <input
                id="diary-rec-date"
                type="date"
                value={rDate}
                onChange={(e) => setRDate(e.target.value)}
                className="min-h-12 w-full rounded-xl border border-[var(--mimir-border)] bg-[var(--mimir-surface-2)] px-3"
              />
            </div>
          </div>
          <div>
            <label htmlFor="diary-rec-title" className="mb-1 block text-sm font-medium">
              Titolo
            </label>
            <input
              id="diary-rec-title"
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
              <label htmlFor="diary-rec-anger" className="mb-1 block text-sm font-medium">
                Livello rabbia ({rAnger}/5)
              </label>
              <input
                id="diary-rec-anger"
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
              <label htmlFor="diary-rec-occ" className="mb-1 block text-sm font-medium">
                Occasione (es. Compleanno, Natale)
              </label>
              <input
                id="diary-rec-occ"
                type="text"
                value={rOccasion}
                onChange={(e) => setROccasion(e.target.value)}
                className="min-h-12 w-full rounded-xl border border-[var(--mimir-border)] bg-[var(--mimir-surface-2)] px-3"
              />
            </div>
          ) : null}
          <div>
            <label htmlFor="diary-rec-summary" className="mb-1 block text-sm font-medium">
              Dettagli / Verbale
            </label>
            <textarea
              id="diary-rec-summary"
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
