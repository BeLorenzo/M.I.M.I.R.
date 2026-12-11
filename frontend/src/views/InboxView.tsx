import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Check, CheckCheck, Info, ShieldAlert, X } from "lucide-react";
import { ModalDialog } from "../components/ModalDialog";
import { useI18n } from "../i18n/I18nContext";
import { api } from "../lib/api";
import {
  fromDateInputValue,
  fromDatetimeLocalValue,
  toDateInputValue,
  toDatetimeLocalValue,
} from "../lib/format";
import type { Person, ProposalAlert, StagingProposal } from "../types/api";

function alertStyle(severity: ProposalAlert["severity"]) {
  if (severity === "critical") {
    return {
      cls: "border-l-2 border-[var(--mimir-danger)] bg-[var(--mimir-well)] text-[var(--mimir-danger)]",
      Icon: ShieldAlert,
    };
  }
  if (severity === "warning") {
    return {
      cls: "border-l-2 border-[var(--mimir-warning)] bg-[var(--mimir-well)] text-[var(--mimir-warning)]",
      Icon: AlertTriangle,
    };
  }
  return {
    cls: "border-l-2 border-[var(--mimir-accent)] bg-[var(--mimir-well)] text-[var(--mimir-accent)]",
    Icon: Info,
  };
}

function normalizeListGroupClient(raw: unknown): string {
  const str = String(raw ?? "general").trim().toLowerCase();
  if (str === "spesa") return "groceries";
  if (str === "casa") return "home";
  if (str === "lavoro") return "work";
  if (str === "generale") return "general";
  return str || "general";
}

interface ProposalCardProps {
  proposal: StagingProposal;
  people: Person[];
  onApprove: (id: string, overrides?: Record<string, unknown>) => void;
  onReject: (id: string) => void;
  busy: boolean;
}

function ProposalCard({ proposal, people, onApprove, onReject, busy }: ProposalCardProps) {
  const {
    t,
    listGroupLabel,
    recordKindLabel,
    alertTypeLabel,
    personRoleLabel,
    stagingTableLabel,
    stagingActionLabel,
  } = useI18n();

  const [draft, setDraft] = useState<Record<string, unknown>>(() => ({
    ...proposal.proposed_data,
  }));
  const [aliasesText, setAliasesText] = useState<string>(() =>
    Array.isArray(proposal.proposed_data.aliases)
      ? (proposal.proposed_data.aliases as string[]).join(", ")
      : ""
  );
  const [dirty, setDirty] = useState(false);

  const updateDraft = (key: string, value: unknown) => {
    setDraft((prev) => ({ ...prev, [key]: value }));
    setDirty(true);
  };

  const handleApprove = () => {
    if (!dirty) {
      onApprove(proposal.id);
      return;
    }
    const overrides = { ...draft };
    if (proposal.target_table === "people") {
      overrides.aliases = aliasesText
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
    }
    if (proposal.target_table === "tasks") {
      if (overrides.due_at === "") {
        overrides.due_at = null;
      } else if (
        typeof overrides.due_at === "string" &&
        /^\d{4}-\d{2}-\d{2}$/.test(overrides.due_at)
      ) {
        overrides.due_at = fromDateInputValue(overrides.due_at);
      }
    }
    if (proposal.target_table === "events") {
      if (
        typeof overrides.start_at === "string" &&
        !overrides.start_at.includes("Z") &&
        !overrides.start_at.includes("+")
      ) {
        overrides.start_at = fromDatetimeLocalValue(overrides.start_at);
      }
      if (
        typeof overrides.end_at === "string" &&
        !overrides.end_at.includes("Z") &&
        !overrides.end_at.includes("+")
      ) {
        overrides.end_at = fromDatetimeLocalValue(overrides.end_at);
      }
    }
    onApprove(proposal.id, overrides);
  };

  return (
    <article className="rounded-2xl border border-[var(--mimir-border)] bg-[var(--mimir-surface)] p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="font-tabular text-xs font-semibold uppercase tracking-wider text-[var(--mimir-accent)]">
            {stagingTableLabel(proposal.target_table)}
          </span>
          <span className="text-[var(--mimir-border)]" aria-hidden="true">
            ·
          </span>
          <span className="font-tabular text-xs uppercase tracking-wider text-[var(--mimir-muted)]">
            {stagingActionLabel(proposal.action)}
          </span>
        </div>
      </div>

      {/* Alerts */}
      {proposal.alerts.length > 0 ? (
        <div className="mb-4 space-y-2">
          {proposal.alerts.map((al, idx) => {
            const { cls, Icon } = alertStyle(al.severity);
            return (
              <div
                key={`${al.type}-${idx}`}
                className={`flex items-start gap-2.5 rounded-xl px-3.5 py-2.5 text-sm ${cls}`}
              >
                <Icon className="mt-0.5 h-4 w-4 shrink-0" />
                <div>
                  <span className="font-tabular mr-2 text-xs font-bold uppercase tracking-wider">
                    {alertTypeLabel(al.type)}:
                  </span>
                  <span className="text-[var(--mimir-text)]">{al.message}</span>
                </div>
              </div>
            );
          })}
        </div>
      ) : null}

      {/* Inline Editable Fields */}
      {proposal.target_table === "people" ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label
              htmlFor={`name-${proposal.id}`}
              className="mb-1 block text-xs font-semibold text-[var(--mimir-muted)]"
            >
              {t("inbox_displayName")}
            </label>
            <input
              id={`name-${proposal.id}`}
              type="text"
              value={String(draft.display_name ?? "")}
              onChange={(e) => updateDraft("display_name", e.target.value)}
              className="mimir-input min-h-11 w-full rounded-xl px-3 text-sm"
            />
          </div>
          <div>
            <label
              htmlFor={`rel-${proposal.id}`}
              className="mb-1 block text-xs font-semibold text-[var(--mimir-muted)]"
            >
              {t("inbox_relation")}
            </label>
            <input
              id={`rel-${proposal.id}`}
              type="text"
              value={String(draft.relation ?? "")}
              onChange={(e) => updateDraft("relation", e.target.value || null)}
              className="mimir-input min-h-11 w-full rounded-xl px-3 text-sm"
            />
          </div>
          <div>
            <label
              htmlFor={`aliases-${proposal.id}`}
              className="mb-1 block text-xs font-semibold text-[var(--mimir-muted)]"
            >
              {t("inbox_aliasesComma")}
            </label>
            <input
              id={`aliases-${proposal.id}`}
              type="text"
              placeholder={t("inbox_aliasesPlaceholder")}
              value={aliasesText}
              onChange={(e) => {
                setAliasesText(e.target.value);
                setDirty(true);
              }}
              className="mimir-input min-h-11 w-full rounded-xl px-3 text-sm"
            />
          </div>
          <div>
            <label
              htmlFor={`sent-${proposal.id}`}
              className="mb-1 block text-xs font-semibold text-[var(--mimir-muted)]"
            >
              {t("inbox_sentimentRange")}
            </label>
            <select
              id={`sent-${proposal.id}`}
              value={
                draft.sentiment === null || draft.sentiment === undefined
                  ? ""
                  : String(draft.sentiment)
              }
              onChange={(e) =>
                updateDraft("sentiment", e.target.value === "" ? null : Number(e.target.value))
              }
              className="mimir-input min-h-11 w-full rounded-xl px-3 text-sm"
            >
              <option value="">{t("inbox_sentimentUnset")}</option>
              <option value="-2">{t("people_sentimentMinus2")}</option>
              <option value="-1">{t("people_sentimentMinus1")}</option>
              <option value="0">{t("people_sentiment0")}</option>
              <option value="1">{t("people_sentimentPlus1")}</option>
              <option value="2">{t("people_sentimentPlus2")}</option>
            </select>
          </div>
          {proposal.action !== "create" && people.length > 0 ? (
            <div className="sm:col-span-2">
              <label
                htmlFor={`target-${proposal.id}`}
                className="mb-1 block text-xs font-semibold text-[var(--mimir-muted)]"
              >
                {t("inbox_targetPerson")}
              </label>
              <select
                id={`target-${proposal.id}`}
                value={String(draft.target_person_id ?? proposal.target_id ?? "")}
                onChange={(e) => updateDraft("target_person_id", e.target.value || null)}
                className="mimir-input min-h-11 w-full rounded-xl px-3 text-sm"
              >
                <option value="">{t("inbox_selectPerson")}</option>
                {people.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.display_name} {p.relation ? `(${p.relation})` : ""}
                  </option>
                ))}
              </select>
            </div>
          ) : null}
          <div className="sm:col-span-2">
            <label
              htmlFor={`pnotes-${proposal.id}`}
              className="mb-1 block text-xs font-semibold text-[var(--mimir-muted)]"
            >
              {t("inbox_notes")}
            </label>
            <textarea
              id={`pnotes-${proposal.id}`}
              rows={2}
              value={String(draft.notes ?? "")}
              onChange={(e) => updateDraft("notes", e.target.value || null)}
              className="mimir-input w-full rounded-xl p-2.5 text-sm"
            />
          </div>
        </div>
      ) : null}

      {proposal.target_table === "events" ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label
              htmlFor={`ev-title-${proposal.id}`}
              className="mb-1 block text-xs font-semibold text-[var(--mimir-muted)]"
            >
              {t("inbox_eventTitle")}
            </label>
            <input
              id={`ev-title-${proposal.id}`}
              type="text"
              value={String(draft.title ?? "")}
              onChange={(e) => updateDraft("title", e.target.value)}
              className="mimir-input min-h-11 w-full rounded-xl px-3 text-sm"
            />
          </div>
          <div>
            <label
              htmlFor={`ev-start-${proposal.id}`}
              className="mb-1 block text-xs font-semibold text-[var(--mimir-muted)]"
            >
              {t("inbox_startAt")}
            </label>
            <input
              id={`ev-start-${proposal.id}`}
              type="datetime-local"
              value={
                typeof draft.start_at === "string" && draft.start_at.length === 16
                  ? draft.start_at
                  : toDatetimeLocalValue(String(draft.start_at ?? ""))
              }
              onChange={(e) => updateDraft("start_at", e.target.value)}
              className="mimir-input font-tabular min-h-11 w-full rounded-xl px-3 text-sm"
            />
          </div>
          <div>
            <label
              htmlFor={`ev-end-${proposal.id}`}
              className="mb-1 block text-xs font-semibold text-[var(--mimir-muted)]"
            >
              {t("inbox_endAt")}
            </label>
            <input
              id={`ev-end-${proposal.id}`}
              type="datetime-local"
              value={
                typeof draft.end_at === "string" && draft.end_at.length === 16
                  ? draft.end_at
                  : toDatetimeLocalValue(String(draft.end_at ?? ""))
              }
              onChange={(e) => updateDraft("end_at", e.target.value)}
              className="mimir-input font-tabular min-h-11 w-full rounded-xl px-3 text-sm"
            />
          </div>
          <div>
            <label
              htmlFor={`ev-loc-${proposal.id}`}
              className="mb-1 block text-xs font-semibold text-[var(--mimir-muted)]"
            >
              {t("inbox_location")}
            </label>
            <input
              id={`ev-loc-${proposal.id}`}
              type="text"
              value={String(draft.location ?? "")}
              onChange={(e) => updateDraft("location", e.target.value || null)}
              className="mimir-input min-h-11 w-full rounded-xl px-3 text-sm"
            />
          </div>
          <div>
            <label
              htmlFor={`ev-desc-${proposal.id}`}
              className="mb-1 block text-xs font-semibold text-[var(--mimir-muted)]"
            >
              {t("inbox_description")}
            </label>
            <input
              id={`ev-desc-${proposal.id}`}
              type="text"
              value={String(draft.description ?? "")}
              onChange={(e) => updateDraft("description", e.target.value || null)}
              className="mimir-input min-h-11 w-full rounded-xl px-3 text-sm"
            />
          </div>
        </div>
      ) : null}

      {proposal.target_table === "tasks" ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label
              htmlFor={`t-title-${proposal.id}`}
              className="mb-1 block text-xs font-semibold text-[var(--mimir-muted)]"
            >
              {t("inbox_taskTitle")}
            </label>
            <input
              id={`t-title-${proposal.id}`}
              type="text"
              value={String(draft.title ?? "")}
              onChange={(e) => updateDraft("title", e.target.value)}
              className="mimir-input min-h-11 w-full rounded-xl px-3 text-sm"
            />
          </div>
          <div>
            <label
              htmlFor={`t-grp-${proposal.id}`}
              className="mb-1 block text-xs font-semibold text-[var(--mimir-muted)]"
            >
              {t("inbox_list")}
            </label>
            <select
              id={`t-grp-${proposal.id}`}
              value={normalizeListGroupClient(draft.list_group)}
              onChange={(e) => updateDraft("list_group", e.target.value)}
              className="mimir-input min-h-11 w-full rounded-xl px-3 text-sm"
            >
              <option value="groceries">{listGroupLabel("groceries")}</option>
              <option value="home">{listGroupLabel("home")}</option>
              <option value="work">{listGroupLabel("work")}</option>
              <option value="general">{listGroupLabel("general")}</option>
            </select>
          </div>
          <div>
            <label
              htmlFor={`t-person-${proposal.id}`}
              className="mb-1 block text-xs font-semibold text-[var(--mimir-muted)]"
            >
              {t("inbox_linkedPerson")}
            </label>
            <select
              id={`t-person-${proposal.id}`}
              value={String(draft.person_id ?? "")}
              onChange={(e) => updateDraft("person_id", e.target.value || null)}
              className="mimir-input min-h-11 w-full rounded-xl px-3 text-sm"
            >
              <option value="">{t("common_none")}</option>
              {people.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.display_name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label
              htmlFor={`t-due-${proposal.id}`}
              className="mb-1 block text-xs font-semibold text-[var(--mimir-muted)]"
            >
              {t("inbox_dueBy")}
            </label>
            <input
              id={`t-due-${proposal.id}`}
              type="date"
              value={
                typeof draft.due_at === "string" && /^\d{4}-\d{2}-\d{2}$/.test(draft.due_at)
                  ? draft.due_at
                  : toDateInputValue(typeof draft.due_at === "string" ? draft.due_at : null)
              }
              onChange={(e) => updateDraft("due_at", e.target.value)}
              className="mimir-input font-tabular min-h-11 w-full rounded-xl px-3 text-sm"
            />
          </div>
          <div>
            <label
              htmlFor={`t-notes-${proposal.id}`}
              className="mb-1 block text-xs font-semibold text-[var(--mimir-muted)]"
            >
              {t("inbox_notes")}
            </label>
            <input
              id={`t-notes-${proposal.id}`}
              type="text"
              value={String(draft.notes ?? "")}
              onChange={(e) => updateDraft("notes", e.target.value || null)}
              className="mimir-input min-h-11 w-full rounded-xl px-3 text-sm"
            />
          </div>
        </div>
      ) : null}

      {proposal.target_table === "ideas" ? (
        <div className="space-y-3">
          <div>
            <label
              htmlFor={`i-title-${proposal.id}`}
              className="mb-1 block text-xs font-semibold text-[var(--mimir-muted)]"
            >
              {t("inbox_ideaTitle")}
            </label>
            <input
              id={`i-title-${proposal.id}`}
              type="text"
              value={String(draft.title ?? "")}
              onChange={(e) => updateDraft("title", e.target.value)}
              className="mimir-input min-h-11 w-full rounded-xl px-3 text-sm"
            />
          </div>
          <div>
            <label
              htmlFor={`i-crit-${proposal.id}`}
              className="mb-1 block text-xs font-semibold text-[var(--mimir-muted)]"
            >
              {t("inbox_aiCritique")}
            </label>
            <textarea
              id={`i-crit-${proposal.id}`}
              rows={2}
              value={String(draft.ai_critique ?? "")}
              onChange={(e) => updateDraft("ai_critique", e.target.value)}
              className="mimir-input w-full rounded-xl p-2.5 text-sm"
            />
          </div>
        </div>
      ) : null}

      {proposal.target_table === "records" ? (
        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label
                htmlFor={`r-kind-${proposal.id}`}
                className="mb-1 block text-xs font-semibold text-[var(--mimir-muted)]"
              >
                {t("inbox_recordType")}
              </label>
              <select
                id={`r-kind-${proposal.id}`}
                value={String(draft.kind ?? "note")}
                onChange={(e) => updateDraft("kind", e.target.value)}
                className="mimir-input min-h-11 w-full rounded-xl px-3 text-sm"
              >
                <option value="gift_given">{recordKindLabel("gift_given")}</option>
                <option value="gift_idea">{recordKindLabel("gift_idea")}</option>
                <option value="rant">{recordKindLabel("rant")}</option>
                <option value="fact">{recordKindLabel("fact")}</option>
                <option value="preference">{recordKindLabel("preference")}</option>
                <option value="note">{recordKindLabel("note")}</option>
              </select>
            </div>
            <div>
              <label
                htmlFor={`r-title-${proposal.id}`}
                className="mb-1 block text-xs font-semibold text-[var(--mimir-muted)]"
              >
                {t("inbox_titleLabel")}
              </label>
              <input
                id={`r-title-${proposal.id}`}
                type="text"
                value={String(draft.title ?? "")}
                onChange={(e) => updateDraft("title", e.target.value)}
                className="mimir-input min-h-11 w-full rounded-xl px-3 text-sm"
              />
            </div>
          </div>
          <div>
            <label
              htmlFor={`r-sum-${proposal.id}`}
              className="mb-1 block text-xs font-semibold text-[var(--mimir-muted)]"
            >
              {t("inbox_summaryDetails")}
            </label>
            <textarea
              id={`r-sum-${proposal.id}`}
              rows={2}
              value={String(draft.summary ?? "")}
              onChange={(e) => updateDraft("summary", e.target.value)}
              className="mimir-input w-full rounded-xl p-2.5 text-sm"
            />
          </div>
          {Array.isArray(draft.people) && draft.people.length > 0 ? (
            <p className="text-xs text-[var(--mimir-muted)]">
              {t("inbox_peopleLabel")}:{" "}
              {(draft.people as Array<{ person_name?: string; person_id?: string; role?: string }>)
                .map(
                  (p) =>
                    `${p.person_name || p.person_id || t("common_unknown")} (${personRoleLabel(p.role || "subject")})`
                )
                .join(", ")}
            </p>
          ) : null}
        </div>
      ) : null}

      <div className="mt-4 flex flex-wrap justify-end gap-2.5 border-t border-[var(--mimir-border)] pt-3">
        <button
          type="button"
          onClick={() => onReject(proposal.id)}
          disabled={busy}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-[var(--mimir-border)] px-4 text-sm font-semibold text-[var(--mimir-danger)] transition hover:bg-[var(--mimir-danger-soft)] disabled:opacity-50"
        >
          <X className="h-4 w-4" />
          <span>{t("inbox_reject")}</span>
        </button>
        <button
          type="button"
          onClick={handleApprove}
          disabled={busy}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-[var(--mimir-accent)] px-5 text-sm font-semibold text-[var(--mimir-accent-ink)] transition hover:bg-[var(--mimir-accent-hover)] disabled:opacity-50"
        >
          <Check className="h-4 w-4" />
          <span>{dirty ? t("inbox_saveAndApprove") : t("inbox_approve")}</span>
        </button>
      </div>
    </article>
  );
}

export function InboxView() {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const [confirmApproveAllOpen, setConfirmApproveAllOpen] = useState(false);

  const stagingQuery = useQuery({
    queryKey: ["staging", "pending"],
    queryFn: () => api.listStaging("pending"),
  });

  const peopleQuery = useQuery({
    queryKey: ["people"],
    queryFn: () => api.listPeople(),
  });

  const invalidateAll = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["staging"] }),
      queryClient.invalidateQueries({ queryKey: ["recordings"] }),
      queryClient.invalidateQueries({ queryKey: ["people"] }),
      queryClient.invalidateQueries({ queryKey: ["events"] }),
      queryClient.invalidateQueries({ queryKey: ["tasks"] }),
      queryClient.invalidateQueries({ queryKey: ["ideas"] }),
      queryClient.invalidateQueries({ queryKey: ["records"] }),
    ]);
  };

  const approveMutation = useMutation({
    mutationFn: ({ id, overrides }: { id: string; overrides?: Record<string, unknown> }) =>
      api.approveProposal(id, overrides),
    onSuccess: invalidateAll,
  });

  const rejectMutation = useMutation({
    mutationFn: (id: string) => api.rejectProposal(id),
    onSuccess: invalidateAll,
  });

  const approveAllMutation = useMutation({
    mutationFn: () => api.approveAllProposals(),
    onSuccess: async () => {
      setConfirmApproveAllOpen(false);
      await invalidateAll();
    },
  });

  const proposals = stagingQuery.data ?? [];
  const people = peopleQuery.data ?? [];
  const hasAlerts = proposals.some((p) => p.alerts.length > 0);
  const busy =
    approveMutation.isPending || rejectMutation.isPending || approveAllMutation.isPending;

  return (
    <div className="space-y-5 pb-32 md:pb-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <h1 className="font-display text-2xl tracking-tight text-[var(--mimir-text)] sm:text-3xl">
            {t("inbox_title")}
          </h1>
          <p className="text-sm text-[var(--mimir-muted)]">{t("inbox_subtitle")}</p>
        </div>

        {proposals.length > 0 ? (
          <div className="mimir-dock fixed inset-x-0 bottom-0 z-20 px-3.5 pt-2.5 md:static md:z-auto md:border-0 md:bg-transparent md:p-0 md:backdrop-blur-none">
            <button
              type="button"
              onClick={() => {
                if (hasAlerts) {
                  setConfirmApproveAllOpen(true);
                } else {
                  approveAllMutation.mutate();
                }
              }}
              disabled={busy}
              className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-[var(--mimir-accent)] px-5 text-sm font-semibold text-[var(--mimir-accent-ink)] transition hover:bg-[var(--mimir-accent-hover)] disabled:opacity-50 md:w-auto md:rounded-xl"
            >
              <CheckCheck className="h-4 w-4" />
              <span>
                {t("inbox_approveAll")} (<span className="font-tabular">{proposals.length}</span>)
              </span>
            </button>
          </div>
        ) : null}
      </div>

      {stagingQuery.isLoading ? (
        <div className="rounded-2xl border border-[var(--mimir-border)] bg-[var(--mimir-surface)] p-6 text-sm text-[var(--mimir-muted)]">
          {t("inbox_loading")}
        </div>
      ) : proposals.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[var(--mimir-border)] p-10 text-center text-sm text-[var(--mimir-muted)]">
          {t("inbox_empty")}
        </div>
      ) : (
        <div className="space-y-4">
          {proposals.map((prop) => (
            <ProposalCard
              key={prop.id}
              proposal={prop}
              people={people}
              onApprove={(id, overrides) => approveMutation.mutate({ id, overrides })}
              onReject={(id) => rejectMutation.mutate(id)}
              busy={busy}
            />
          ))}
        </div>
      )}

      <ModalDialog
        open={confirmApproveAllOpen}
        onClose={() => setConfirmApproveAllOpen(false)}
        title={t("inbox_confirmApproveAllTitle")}
      >
        <p className="text-sm text-[var(--mimir-muted)]">{t("inbox_confirmApproveAllBody")}</p>
        <div className="mt-5 flex justify-end gap-2.5">
          <button
            type="button"
            autoFocus
            onClick={() => setConfirmApproveAllOpen(false)}
            className="min-h-11 rounded-xl border border-[var(--mimir-border)] px-4 text-sm font-semibold text-[var(--mimir-text)] transition hover:bg-[var(--mimir-surface-2)]"
          >
            {t("common_cancel")}
          </button>
          <button
            type="button"
            onClick={() => approveAllMutation.mutate()}
            disabled={approveAllMutation.isPending}
            className="min-h-11 rounded-xl bg-[var(--mimir-accent)] px-4 text-sm font-semibold text-[var(--mimir-accent-ink)] transition hover:bg-[var(--mimir-accent-hover)] disabled:opacity-50"
          >
            {t("inbox_approveAllAnyway")}
          </button>
        </div>
      </ModalDialog>
    </div>
  );
}
