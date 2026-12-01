import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Edit3, Flame, Lightbulb, Plus, Search, Trash2 } from "lucide-react";
import { ModalDialog } from "../components/ModalDialog";
import { api } from "../lib/api";
import type { IdeaItem, IdeaStatus } from "../types/api";

const STATUS_TABS: Array<{ id: "all" | IdeaStatus; label: string }> = [
  { id: "all", label: "Tutte" },
  { id: "active", label: "Attive" },
  { id: "parked", label: "Parcheggiate" },
  { id: "done", label: "Fatte" },
  { id: "dropped", label: "Scartate" },
];

export function IdeasView() {
  const queryClient = useQueryClient();
  const [searchQ, setSearchQ] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | IdeaStatus>("active");

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<IdeaItem | null>(null);
  const [title, setTitle] = useState("");
  const [summary, setSummary] = useState("");
  const [details, setDetails] = useState("");
  const [critique, setCritique] = useState("");
  const [stepsText, setStepsText] = useState("");
  const [tagsText, setTagsText] = useState("");
  const [status, setStatus] = useState<IdeaStatus>("active");

  const ideasQuery = useQuery({
    queryKey: ["ideas", statusFilter, searchQ],
    queryFn: () =>
      api.listIdeas({
        status: statusFilter === "all" ? undefined : statusFilter,
        q: searchQ.trim() || undefined,
      }),
  });

  const saveMutation = useMutation({
    mutationFn: (payload: Record<string, unknown>) =>
      editing ? api.updateIdea(editing.id, payload) : api.createIdea(payload),
    onSuccess: async () => {
      setModalOpen(false);
      setEditing(null);
      await queryClient.invalidateQueries({ queryKey: ["ideas"] });
    },
  });

  const statusMutation = useMutation({
    mutationFn: ({ id, nextStatus }: { id: string; nextStatus: IdeaStatus }) =>
      api.updateIdea(id, { status: nextStatus }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["ideas"] });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => api.deleteIdea(id),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["ideas"] });
    },
  });

  const openNew = () => {
    setEditing(null);
    setTitle("");
    setSummary("");
    setDetails("");
    setCritique("");
    setStepsText("");
    setTagsText("");
    setStatus("active");
    setModalOpen(true);
  };

  const openEdit = (idea: IdeaItem) => {
    setEditing(idea);
    setTitle(idea.title);
    setSummary(idea.summary ?? "");
    setDetails(idea.details ?? "");
    setCritique(idea.ai_critique ?? "");
    setStepsText((idea.next_steps || []).join("\n"));
    setTagsText((idea.tags || []).join(", "));
    setStatus(idea.status);
    setModalOpen(true);
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    saveMutation.mutate({
      title: title.trim(),
      summary: summary.trim() || null,
      details: details.trim() || null,
      ai_critique: critique.trim() || null,
      next_steps: stepsText
        .split("\n")
        .map((s) => s.trim())
        .filter(Boolean),
      tags: tagsText
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
      status,
    });
  };

  const ideas = ideasQuery.data ?? [];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Lightbulb className="h-5 w-5 text-amber-400" />
          <h1 className="text-xl font-bold">Idee &amp; Filtro Anti-Fuffa</h1>
        </div>
        <button
          type="button"
          onClick={openNew}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-[var(--mimir-accent)] px-4 text-sm font-semibold text-white hover:bg-[var(--mimir-accent-hover)]"
        >
          <Plus className="h-4 w-4" />
          <span>Nuova idea</span>
        </button>
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <search className="relative flex-1 sm:max-w-sm">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--mimir-muted)]" />
          <input
            type="search"
            aria-label="Cerca idee"
            placeholder="Cerca nelle idee (FTS italiano)..."
            value={searchQ}
            onChange={(e) => setSearchQ(e.target.value)}
            className="min-h-11 w-full rounded-xl border border-[var(--mimir-border)] bg-[var(--mimir-surface)] pl-10 pr-3.5 text-sm"
          />
        </search>

        <div className="flex flex-wrap gap-1.5">
          {STATUS_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStatusFilter(tab.id)}
              className={`min-h-10 rounded-xl px-3 text-xs font-semibold ${
                statusFilter === tab.id
                  ? "bg-[var(--mimir-accent)] text-white"
                  : "border border-[var(--mimir-border)] bg-[var(--mimir-surface)] text-[var(--mimir-muted)]"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {ideasQuery.isLoading ? (
        <p className="text-sm text-[var(--mimir-muted)]">Caricamento idee...</p>
      ) : ideas.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[var(--mimir-border)] p-10 text-center text-sm text-[var(--mimir-muted)]">
          Nessuna idea trovata.
        </div>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {ideas.map((idea) => (
            <article
              key={idea.id}
              className="flex flex-col justify-between rounded-2xl border border-[var(--mimir-border)] bg-[var(--mimir-surface)] p-5 shadow-sm"
            >
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h2 className="text-base font-bold">{idea.title}</h2>
                    {idea.summary ? (
                      <p className="mt-1 text-sm text-[var(--mimir-muted)]">{idea.summary}</p>
                    ) : null}
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      onClick={() => openEdit(idea)}
                      aria-label={`Modifica ${idea.title}`}
                      className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl text-[var(--mimir-muted)] hover:bg-[var(--mimir-surface-2)]"
                    >
                      <Edit3 className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteMutation.mutate(idea.id)}
                      aria-label={`Elimina ${idea.title}`}
                      className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl text-[var(--mimir-muted)] hover:text-rose-500"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                {idea.details ? (
                  <p className="whitespace-pre-line text-sm text-[var(--mimir-text)]/90">
                    {idea.details}
                  </p>
                ) : null}

                {idea.ai_critique ? (
                  <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3.5">
                    <div className="mb-1 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-amber-500">
                      <Flame className="h-3.5 w-3.5" />
                      <span>Valutazione Critica AI</span>
                    </div>
                    <p className="text-sm leading-relaxed">{idea.ai_critique}</p>
                  </div>
                ) : null}

                {idea.next_steps && idea.next_steps.length > 0 ? (
                  <div>
                    <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-[var(--mimir-muted)]">
                      Prossimi passi concreti
                    </p>
                    <ul className="list-inside list-disc space-y-1 text-sm">
                      {idea.next_steps.map((step, i) => (
                        <li key={i}>{step}</li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </div>

              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--mimir-border)] pt-3">
                <div className="flex flex-wrap gap-1.5">
                  {(idea.tags || []).map((tag) => (
                    <span
                      key={tag}
                      className="rounded-full bg-[var(--mimir-surface-2)] px-2.5 py-0.5 text-xs text-[var(--mimir-muted)]"
                    >
                      #{tag}
                    </span>
                  ))}
                </div>

                <select
                  aria-label={`Stato idea ${idea.title}`}
                  value={idea.status}
                  onChange={(e) =>
                    statusMutation.mutate({
                      id: idea.id,
                      nextStatus: e.target.value as IdeaStatus,
                    })
                  }
                  className="min-h-10 rounded-xl border border-[var(--mimir-border)] bg-[var(--mimir-surface-2)] px-2.5 text-xs font-semibold"
                >
                  <option value="active">active</option>
                  <option value="parked">parked</option>
                  <option value="done">done</option>
                  <option value="dropped">dropped</option>
                </select>
              </div>
            </article>
          ))}
        </div>
      )}

      <ModalDialog
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? "Modifica Idea" : "Nuova Idea"}
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="idea-title" className="mb-1 block text-sm font-medium">
              Titolo
            </label>
            <input
              id="idea-title"
              type="text"
              required
              autoFocus
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="min-h-12 w-full rounded-xl border border-[var(--mimir-border)] bg-[var(--mimir-surface-2)] px-3"
            />
          </div>
          <div>
            <label htmlFor="idea-summary" className="mb-1 block text-sm font-medium">
              Riassunto
            </label>
            <input
              id="idea-summary"
              type="text"
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              className="min-h-12 w-full rounded-xl border border-[var(--mimir-border)] bg-[var(--mimir-surface-2)] px-3"
            />
          </div>
          <div>
            <label htmlFor="idea-details" className="mb-1 block text-sm font-medium">
              Dettagli
            </label>
            <textarea
              id="idea-details"
              rows={2}
              value={details}
              onChange={(e) => setDetails(e.target.value)}
              className="w-full rounded-xl border border-[var(--mimir-border)] bg-[var(--mimir-surface-2)] p-3"
            />
          </div>
          <div>
            <label htmlFor="idea-critique" className="mb-1 block text-sm font-medium">
              Valutazione critica
            </label>
            <textarea
              id="idea-critique"
              rows={2}
              value={critique}
              onChange={(e) => setCritique(e.target.value)}
              className="w-full rounded-xl border border-[var(--mimir-border)] bg-[var(--mimir-surface-2)] p-3"
            />
          </div>
          <div>
            <label htmlFor="idea-steps" className="mb-1 block text-sm font-medium">
              Prossimi passi (uno per riga)
            </label>
            <textarea
              id="idea-steps"
              rows={2}
              value={stepsText}
              onChange={(e) => setStepsText(e.target.value)}
              className="w-full rounded-xl border border-[var(--mimir-border)] bg-[var(--mimir-surface-2)] p-3"
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="idea-tags" className="mb-1 block text-sm font-medium">
                Tag (separati da virgola)
              </label>
              <input
                id="idea-tags"
                type="text"
                value={tagsText}
                onChange={(e) => setTagsText(e.target.value)}
                className="min-h-12 w-full rounded-xl border border-[var(--mimir-border)] bg-[var(--mimir-surface-2)] px-3"
              />
            </div>
            <div>
              <label htmlFor="idea-status" className="mb-1 block text-sm font-medium">
                Stato
              </label>
              <select
                id="idea-status"
                value={status}
                onChange={(e) => setStatus(e.target.value as IdeaStatus)}
                className="min-h-12 w-full rounded-xl border border-[var(--mimir-border)] bg-[var(--mimir-surface-2)] px-3"
              >
                <option value="active">active</option>
                <option value="parked">parked</option>
                <option value="done">done</option>
                <option value="dropped">dropped</option>
              </select>
            </div>
          </div>
          <div className="flex justify-end gap-2.5">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="min-h-11 rounded-xl border border-[var(--mimir-border)] px-4 text-sm font-semibold"
            >
              Annulla
            </button>
            <button
              type="submit"
              disabled={saveMutation.isPending}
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
