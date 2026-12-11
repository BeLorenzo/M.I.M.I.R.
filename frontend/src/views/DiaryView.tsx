import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BookOpen, Plus } from "lucide-react";
import { RecordCard } from "../components/RecordCard";
import { RecordModal } from "../components/RecordModal";
import { useI18n } from "../i18n/I18nContext";
import { api } from "../lib/api";
import type { RecordItem } from "../types/api";

type DiaryFilter = "all" | "rant" | "gifts" | "facts" | "unlinked";

interface DiaryViewProps {
  onOpenPerson: (personId: string) => void;
}

export function DiaryView({ onOpenPerson }: DiaryViewProps) {
  const { t } = useI18n();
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
    <div className="space-y-5 pb-32 md:pb-6">
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div className="flex items-center gap-2.5">
          <BookOpen className="h-5 w-5 text-[var(--mimir-accent)]" />
          <h1 className="font-display text-2xl font-normal tracking-tight sm:text-3xl">
            {t("diary_title")}
          </h1>
        </div>

        {/* Thumb-First Dock on mobile; inline button on md+ */}
        <div className="mimir-dock fixed inset-x-0 bottom-0 z-20 px-3.5 pt-2.5 md:static md:z-auto md:border-0 md:bg-transparent md:p-0 md:backdrop-blur-none">
          <div className="mx-auto flex max-w-5xl justify-end">
            <button
              type="button"
              onClick={openNewRecord}
              className="inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-xl bg-[var(--mimir-accent)] px-4 text-sm font-semibold text-[var(--mimir-accent-ink)] transition hover:bg-[var(--mimir-accent-hover)] md:w-auto"
            >
              <Plus className="h-4 w-4" />
              <span>{t("diary_newRecord")}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Minimal Hairline Filter Tabs */}
      <div className="flex items-center gap-1 overflow-x-auto border-b border-[var(--mimir-border)]">
        {[
          { id: "all", label: t("diary_filterAll") },
          { id: "rant", label: t("diary_filterRants") },
          { id: "gifts", label: t("diary_filterGifts") },
          { id: "facts", label: t("diary_filterFacts") },
          { id: "unlinked", label: t("diary_filterUnlinked") },
        ].map((chip) => {
          const active = diaryFilter === chip.id;
          return (
            <button
              key={chip.id}
              type="button"
              onClick={() => setDiaryFilter(chip.id as DiaryFilter)}
              className={`relative min-h-11 shrink-0 px-3.5 text-xs font-semibold transition-colors ${
                active
                  ? "text-[var(--mimir-accent)]"
                  : "text-[var(--mimir-muted)] hover:text-[var(--mimir-text)]"
              }`}
            >
              <span>{chip.label}</span>
              {active ? (
                <span className="absolute inset-x-2 bottom-0 h-0.5 rounded-full bg-[var(--mimir-accent)]" />
              ) : null}
            </button>
          );
        })}
      </div>

      {recordsQuery.isLoading ? (
        <p className="text-sm text-[var(--mimir-muted)]">{t("diary_loading")}</p>
      ) : diaryRecords.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[var(--mimir-border)] p-10 text-center text-sm text-[var(--mimir-muted)]">
          {t("diary_empty")}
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
