import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Edit3, Flame, Lightbulb, Plus, Search, Trash2 } from "lucide-react";
import { ModalDialog } from "../components/ModalDialog";
import { useI18n } from "../i18n/I18nContext";
import { api } from "../lib/api";
import type { IdeaItem, IdeaStatus } from "../types/api";

const STATUS_IDS: Array<"all" | IdeaStatus> = ["all", "active", "parked", "done", "dropped"];

export function IdeasView() {
  const { t, ideaStatusLabel } = useI18n();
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
    <div className="space-y-5 pb-32 md:pb-6">
      <div className="flex items-center gap-2.5">
        <Lightbulb className="h-5 w-5 text-[var(--mimir-accent)]" />
        <h1 className="font-display text-2xl font-normal tracking-tight sm:text-3xl">
          {t("ideas_title")}
        </h1>
      </div>

      {/* Thumb-First Dock (Search + New idea) */}
      <div className="mimir-dock fixed inset-x-0 bottom-0 z-20 px-3.5 pt-2.5 md:static md:z-auto md:border-0 md:bg-transparent md:p-0 md:backdrop-blur-none">
        <div className="mx-auto flex max-w-5xl items-center gap-2 md:justify-between">
          <search className="relative flex-1 md:max-w-sm">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--mimir-muted)]" />
            <input
              type="search"
              aria-label={t("ideas_searchAria")}
              placeholder={t("ideas_searchPlaceholder")}
              value={searchQ}
              onChange={(e) => setSearchQ(e.target.value)}
              className="mimir-input min-h-11 w-full rounded-xl pl-10 pr-3.5 text-sm"
            />
          </search>

          <button
            type="button"
            onClick={openNew}
            className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl bg-[var(--mimir-accent)] px-3.5 text-sm font-semibold text-[var(--mimir-accent-ink)] transition hover:bg-[var(--mimir-accent-hover)] md:px-4"
          >
            <Plus className="h-4 w-4" />
            <span>{t("ideas_newIdea")}</span>
          </button>
        </div>
      </div>

      {/* Minimal Hairline Status Tabs */}
      <div className="flex items-center gap-1 overflow-x-auto border-b border-[var(--mimir-border)]">
        {STATUS_IDS.map((tabId) => {
          const active = statusFilter === tabId;
          return (
            <button
              key={tabId}
              type="button"
              onClick={() => setStatusFilter(tabId)}
              className={`relative min-h-11 shrink-0 px-3.5 text-xs font-semibold transition-colors ${
                active
                  ? "text-[var(--mimir-accent)]"
                  : "text-[var(--mimir-muted)] hover:text-[var(--mimir-text)]"
              }`}
            >
              <span>{tabId === "all" ? t("ideas_statusAll") : ideaStatusLabel(tabId)}</span>
              {active ? (
                <span className="absolute inset-x-2 bottom-0 h-0.5 rounded-full bg-[var(--mimir-accent)]" />
              ) : null}
            </button>
          );
        })}
      </div>

      {ideasQuery.isLoading ? (
        <p className="text-sm text-[var(--mimir-muted)]">{t("ideas_loading")}</p>
      ) : ideas.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[var(--mimir-border)] p-10 text-center text-sm text-[var(--mimir-muted)]">
          {t("ideas_empty")}
        </div>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {ideas.map((idea) => (
            <article
              key={idea.id}
              className="flex flex-col justify-between rounded-2xl border border-[var(--mimir-border)] bg-[var(--mimir-surface)] p-5"
            >
              <div className="space-y-3.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h2 className="font-display text-xl font-normal leading-snug sm:text-2xl">
                      {idea.title}
                    </h2>
                    {idea.summary ? (
                      <p className="mt-1 text-sm text-[var(--mimir-muted)]">{idea.summary}</p>
                    ) : null}
                  </div>
                  <div className="flex shrink-0 items-center gap-0.5">
                    <button
                      type="button"
                      onClick={() => openEdit(idea)}
                      aria-label={t("common_editItemAria", { title: idea.title })}
                      className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl text-[var(--mimir-muted)] transition hover:bg-[var(--mimir-surface-2)] hover:text-[var(--mimir-text)]"
                    >
                      <Edit3 className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteMutation.mutate(idea.id)}
                      aria-label={t("common_deleteItemAria", { title: idea.title })}
                      className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl text-[var(--mimir-muted)] transition hover:text-[var(--mimir-danger)]"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                {idea.details ? (
                  <p className="whitespace-pre-line text-sm leading-relaxed text-[var(--mimir-text)]/90">
                    {idea.details}
                  </p>
                ) : null}

                {idea.ai_critique ? (
                  <div className="rounded-r-xl border-l-2 border-[var(--mimir-accent)] bg-[var(--mimir-well)] px-4 py-3">
                    <div className="mb-1 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[var(--mimir-accent)]">
                      <Flame className="h-3.5 w-3.5" />
                      <span>{t("ideas_aiCritiqueTitle")}</span>
                    </div>
                    <p className="text-sm leading-relaxed text-[var(--mimir-text)]">
                      {idea.ai_critique}
                    </p>
                  </div>
                ) : null}

                {idea.next_steps && idea.next_steps.length > 0 ? (
                  <div>
                    <p className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-[var(--mimir-muted)]">
                      {t("ideas_nextStepsTitle")}
                    </p>
                    <ul className="space-y-1.5 text-sm">
                      {idea.next_steps.map((step, i) => (
                        <li key={i} className="flex items-start gap-2.5">
                          <span
                            aria-hidden="true"
                            className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--mimir-accent)]"
                          />
                          <span className="leading-relaxed">{step}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </div>

              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--mimir-border-subtle)] pt-3.5">
                <div className="flex flex-wrap gap-1.5">
                  {(idea.tags || []).map((tag) => (
                    <span
                      key={tag}
                      className="font-tabular rounded-full border border-[var(--mimir-border-subtle)] bg-[var(--mimir-well)] px-2.5 py-0.5 text-xs text-[var(--mimir-muted)]"
                    >
                      #{tag}
                    </span>
                  ))}
                </div>

                <select
                  aria-label={t("ideas_statusAria", { title: idea.title })}
                  value={idea.status}
                  onChange={(e) =>
                    statusMutation.mutate({
                      id: idea.id,
                      nextStatus: e.target.value as IdeaStatus,
                    })
                  }
                  className="mimir-input font-tabular min-h-10 rounded-xl px-2.5 text-xs font-semibold"
                >
                  <option value="active">{ideaStatusLabel("active")}</option>
                  <option value="parked">{ideaStatusLabel("parked")}</option>
                  <option value="done">{ideaStatusLabel("done")}</option>
                  <option value="dropped">{ideaStatusLabel("dropped")}</option>
                </select>
              </div>
            </article>
          ))}
        </div>
      )}

      <ModalDialog
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? t("ideas_editIdea") : t("ideas_newIdea")}
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="idea-title" className="mb-1 block text-sm font-medium">
              {t("inbox_titleLabel")}
            </label>
            <input
              id="idea-title"
              type="text"
              required
              autoFocus
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="mimir-input min-h-12 w-full rounded-xl px-3"
            />
          </div>
          <div>
            <label htmlFor="idea-summary" className="mb-1 block text-sm font-medium">
              {t("ideas_summary")}
            </label>
            <input
              id="idea-summary"
              type="text"
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              className="mimir-input min-h-12 w-full rounded-xl px-3"
            />
          </div>
          <div>
            <label htmlFor="idea-details" className="mb-1 block text-sm font-medium">
              {t("ideas_details")}
            </label>
            <textarea
              id="idea-details"
              rows={2}
              value={details}
              onChange={(e) => setDetails(e.target.value)}
              className="mimir-input w-full rounded-xl p-3"
            />
          </div>
          <div>
            <label htmlFor="idea-critique" className="mb-1 block text-sm font-medium">
              {t("ideas_critiqueField")}
            </label>
            <textarea
              id="idea-critique"
              rows={2}
              value={critique}
              onChange={(e) => setCritique(e.target.value)}
              className="mimir-input w-full rounded-xl p-3"
            />
          </div>
          <div>
            <label htmlFor="idea-steps" className="mb-1 block text-sm font-medium">
              {t("ideas_nextStepsField")}
            </label>
            <textarea
              id="idea-steps"
              rows={2}
              value={stepsText}
              onChange={(e) => setStepsText(e.target.value)}
              className="mimir-input w-full rounded-xl p-3"
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="idea-tags" className="mb-1 block text-sm font-medium">
                {t("ideas_tagsComma")}
              </label>
              <input
                id="idea-tags"
                type="text"
                value={tagsText}
                onChange={(e) => setTagsText(e.target.value)}
                className="mimir-input min-h-12 w-full rounded-xl px-3"
              />
            </div>
            <div>
              <label htmlFor="idea-status" className="mb-1 block text-sm font-medium">
                {t("ideas_statusLabel")}
              </label>
              <select
                id="idea-status"
                value={status}
                onChange={(e) => setStatus(e.target.value as IdeaStatus)}
                className="mimir-input min-h-12 w-full rounded-xl px-3"
              >
                <option value="active">{ideaStatusLabel("active")}</option>
                <option value="parked">{ideaStatusLabel("parked")}</option>
                <option value="done">{ideaStatusLabel("done")}</option>
                <option value="dropped">{ideaStatusLabel("dropped")}</option>
              </select>
            </div>
          </div>
          <div className="flex justify-end gap-2.5">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="min-h-11 rounded-xl border border-[var(--mimir-border)] px-4 text-sm font-semibold hover:bg-[var(--mimir-surface-2)]"
            >
              {t("common_cancel")}
            </button>
            <button
              type="submit"
              disabled={saveMutation.isPending}
              className="min-h-11 rounded-xl bg-[var(--mimir-accent)] px-5 text-sm font-semibold text-[var(--mimir-accent-ink)] hover:bg-[var(--mimir-accent-hover)] disabled:opacity-50"
            >
              {t("common_save")}
            </button>
          </div>
        </form>
      </ModalDialog>
    </div>
  );
}
