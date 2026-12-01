import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BookOpen, Plus } from "lucide-react";
import { RecordCard } from "../components/RecordCard";
import { RecordModal } from "../components/RecordModal";
import { api } from "../lib/api";
import type { RecordItem } from "../types/api";

type DiaryFilter = "all" | "rant" | "gifts" | "facts" | "unlinked";

interface DiaryViewProps {
  onOpenPerson: (personId: string) => void;
}

export function DiaryView({ onOpenPerson }: DiaryViewProps) {
  const queryClient = useQueryClient();
  const [diaryFilter, setDiaryFilter] = useState<DiaryFilter>("all");
  const [recordModalOpen, setRecordModalOpen] = useState(false);
  const [editingRecord, setEditingRecord] = useState<RecordItem | null>(null);

  const peopleQuery = useQuery({
    queryKey: ["people"],
    queryFn: () => api.listPeople(),
  });

  const recordsQuery = useQuery({
    queryKey: ["records", "all"],
    queryFn: () => api.listRecords(),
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

  const openNewRecord = () => {
    setEditingRecord(null);
    setRecordModalOpen(true);
  };

  const openEditRecord = (rec: RecordItem) => {
    setEditingRecord(rec);
    setRecordModalOpen(true);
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
              onEdit={openEditRecord}
              onDelete={(id) => deleteRecordMutation.mutate(id)}
              showLinkedPeople
              onOpenPerson={onOpenPerson}
            />
          ))}
        </div>
      )}

      <RecordModal
        open={recordModalOpen}
        onClose={() => {
          setRecordModalOpen(false);
          setEditingRecord(null);
        }}
        editingRecord={editingRecord}
        allPeople={allPeople}
        isPending={saveRecordMutation.isPending}
        onSave={(payload, editingId) => saveRecordMutation.mutate({ payload, editingId })}
        idPrefix="diary-rec"
      />
    </div>
  );
}
