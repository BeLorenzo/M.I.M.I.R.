import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Check, CheckCheck, Info, ShieldAlert, X } from "lucide-react";
import { ModalDialog } from "../components/ModalDialog";
import { api } from "../lib/api";
import {
  fromDateInputValue,
  fromDatetimeLocalValue,
  toDateInputValue,
  toDatetimeLocalValue,
} from "../lib/format";
import type { Person, ProposalAlert, StagingProposal } from "../types/api";

const TABLE_LABELS: Record<StagingProposal["target_table"], string> = {
  people: "Persona",
  events: "Evento Calendar",
  tasks: "Task",
  ideas: "Idea",
  records: "Record",
};

function alertStyle(severity: ProposalAlert["severity"]) {
  if (severity === "critical") {
    return {
      cls: "border-rose-500/40 bg-rose-500/15 text-rose-400",
      Icon: ShieldAlert,
    };
  }
  if (severity === "warning") {
    return {
      cls: "border-amber-500/40 bg-amber-500/15 text-amber-500",
      Icon: AlertTriangle,
    };
  }
  return {
    cls: "border-sky-500/40 bg-sky-500/15 text-sky-400",
    Icon: Info,
  };
}

interface ProposalCardProps {
  proposal: StagingProposal;
  people: Person[];
  onApprove: (id: string, overrides?: Record<string, unknown>) => void;
  onReject: (id: string) => void;
  busy: boolean;
}

function ProposalCard({ proposal, people, onApprove, onReject, busy }: ProposalCardProps) {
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
      if (typeof overrides.start_at === "string" && !overrides.start_at.includes("Z") && !overrides.start_at.includes("+")) {
        overrides.start_at = fromDatetimeLocalValue(overrides.start_at);
      }
      if (typeof overrides.end_at === "string" && !overrides.end_at.includes("Z") && !overrides.end_at.includes("+")) {
        overrides.end_at = fromDatetimeLocalValue(overrides.end_at);
      }
    }
    onApprove(proposal.id, overrides);
  };

  return (
    <article className="rounded-2xl border border-[var(--mimir-border)] bg-[var(--mimir-surface)] p-5 shadow-sm">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="rounded-full bg-[var(--mimir-accent)]/15 px-3 py-1 text-xs font-bold text-[var(--mimir-accent)]">
            {TABLE_LABELS[proposal.target_table]}
          </span>
          <span className="rounded-full bg-[var(--mimir-surface-2)] px-2.5 py-1 text-xs font-medium text-[var(--mimir-muted)]">
            {proposal.action}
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
                className={`flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-sm ${cls}`}
              >
                <Icon className="mt-0.5 h-4 w-4 shrink-0" />
                <div>
                  <span className="mr-2 text-xs font-bold uppercase">{al.type}:</span>
                  <span>{al.message}</span>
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
            <label htmlFor={`name-${proposal.id}`} className="mb-1 block text-xs font-semibold text-[var(--mimir-muted)]">
              Nome visualizzato
            </label>
            <input
              id={`name-${proposal.id}`}
              type="text"
              value={String(draft.display_name ?? "")}
              onChange={(e) => updateDraft("display_name", e.target.value)}
              className="min-h-11 w-full rounded-xl border border-[var(--mimir-border)] bg-[var(--mimir-surface-2)] px-3 text-sm"
            />
          </div>
          <div>
            <label htmlFor={`rel-${proposal.id}`} className="mb-1 block text-xs font-semibold text-[var(--mimir-muted)]">
              Relazione
            </label>
            <input
              id={`rel-${proposal.id}`}
              type="text"
              value={String(draft.relation ?? "")}
              onChange={(e) => updateDraft("relation", e.target.value || null)}
              className="min-h-11 w-full rounded-xl border border-[var(--mimir-border)] bg-[var(--mimir-surface-2)] px-3 text-sm"
            />
          </div>
          <div>
            <label htmlFor={`aliases-${proposal.id}`} className="mb-1 block text-xs font-semibold text-[var(--mimir-muted)]">
              Alias (separati da virgola)
            </label>
            <input
              id={`aliases-${proposal.id}`}
              type="text"
              placeholder="es. Mamma, Mia madre"
              value={aliasesText}
              onChange={(e) => {
                setAliasesText(e.target.value);
                setDirty(true);
              }}
              className="min-h-11 w-full rounded-xl border border-[var(--mimir-border)] bg-[var(--mimir-surface-2)] px-3 text-sm"
            />
          </div>
          <div>
            <label htmlFor={`sent-${proposal.id}`} className="mb-1 block text-xs font-semibold text-[var(--mimir-muted)]">
              Sentiment (-2 .. +2)
            </label>
            <select
              id={`sent-${proposal.id}`}
              value={draft.sentiment === null || draft.sentiment === undefined ? "" : String(draft.sentiment)}
              onChange={(e) =>
                updateDraft("sentiment", e.target.value === "" ? null : Number(e.target.value))
              }
              className="min-h-11 w-full rounded-xl border border-[var(--mimir-border)] bg-[var(--mimir-surface-2)] px-3 text-sm"
            >
              <option value="">Non impostato</option>
              <option value="-2">-2 (Sul cazzo)</option>
              <option value="-1">-1 (Freddo)</option>
              <option value="0">0 (Neutro)</option>
              <option value="1">+1 (Positivo)</option>
              <option value="2">+2 (Top)</option>
            </select>
          </div>
          {proposal.action !== "create" && people.length > 0 ? (
            <div className="sm:col-span-2">
              <label htmlFor={`target-${proposal.id}`} className="mb-1 block text-xs font-semibold text-[var(--mimir-muted)]">
                Persona destinazione (Merge / Aggiorna)
              </label>
              <select
                id={`target-${proposal.id}`}
                value={String(draft.target_person_id ?? proposal.target_id ?? "")}
                onChange={(e) => updateDraft("target_person_id", e.target.value || null)}
                className="min-h-11 w-full rounded-xl border border-[var(--mimir-border)] bg-[var(--mimir-surface-2)] px-3 text-sm"
              >
                <option value="">Seleziona persona...</option>
                {people.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.display_name} {p.relation ? `(${p.relation})` : ""}
                  </option>
                ))}
              </select>
            </div>
          ) : null}
          <div className="sm:col-span-2">
            <label htmlFor={`pnotes-${proposal.id}`} className="mb-1 block text-xs font-semibold text-[var(--mimir-muted)]">
              Note
            </label>
            <textarea
              id={`pnotes-${proposal.id}`}
              rows={2}
              value={String(draft.notes ?? "")}
              onChange={(e) => updateDraft("notes", e.target.value || null)}
              className="w-full rounded-xl border border-[var(--mimir-border)] bg-[var(--mimir-surface-2)] p-2.5 text-sm"
            />
          </div>
        </div>
      ) : null}

      {proposal.target_table === "events" ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label htmlFor={`ev-title-${proposal.id}`} className="mb-1 block text-xs font-semibold text-[var(--mimir-muted)]">
              Titolo evento
            </label>
            <input
              id={`ev-title-${proposal.id}`}
              type="text"
              value={String(draft.title ?? "")}
              onChange={(e) => updateDraft("title", e.target.value)}
              className="min-h-11 w-full rounded-xl border border-[var(--mimir-border)] bg-[var(--mimir-surface-2)] px-3 text-sm"
            />
          </div>
          <div>
            <label htmlFor={`ev-start-${proposal.id}`} className="mb-1 block text-xs font-semibold text-[var(--mimir-muted)]">
              Inizio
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
              className="min-h-11 w-full rounded-xl border border-[var(--mimir-border)] bg-[var(--mimir-surface-2)] px-3 text-sm"
            />
          </div>
          <div>
            <label htmlFor={`ev-end-${proposal.id}`} className="mb-1 block text-xs font-semibold text-[var(--mimir-muted)]">
              Fine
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
              className="min-h-11 w-full rounded-xl border border-[var(--mimir-border)] bg-[var(--mimir-surface-2)] px-3 text-sm"
            />
          </div>
          <div>
            <label htmlFor={`ev-loc-${proposal.id}`} className="mb-1 block text-xs font-semibold text-[var(--mimir-muted)]">
              Luogo
            </label>
            <input
              id={`ev-loc-${proposal.id}`}
              type="text"
              value={String(draft.location ?? "")}
              onChange={(e) => updateDraft("location", e.target.value || null)}
              className="min-h-11 w-full rounded-xl border border-[var(--mimir-border)] bg-[var(--mimir-surface-2)] px-3 text-sm"
            />
          </div>
          <div>
            <label htmlFor={`ev-desc-${proposal.id}`} className="mb-1 block text-xs font-semibold text-[var(--mimir-muted)]">
              Descrizione
            </label>
            <input
              id={`ev-desc-${proposal.id}`}
              type="text"
              value={String(draft.description ?? "")}
              onChange={(e) => updateDraft("description", e.target.value || null)}
              className="min-h-11 w-full rounded-xl border border-[var(--mimir-border)] bg-[var(--mimir-surface-2)] px-3 text-sm"
            />
          </div>
        </div>
      ) : null}

      {proposal.target_table === "tasks" ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label htmlFor={`t-title-${proposal.id}`} className="mb-1 block text-xs font-semibold text-[var(--mimir-muted)]">
              Titolo task
            </label>
            <input
              id={`t-title-${proposal.id}`}
              type="text"
              value={String(draft.title ?? "")}
              onChange={(e) => updateDraft("title", e.target.value)}
              className="min-h-11 w-full rounded-xl border border-[var(--mimir-border)] bg-[var(--mimir-surface-2)] px-3 text-sm"
            />
          </div>
          <div>
            <label htmlFor={`t-grp-${proposal.id}`} className="mb-1 block text-xs font-semibold text-[var(--mimir-muted)]">
              Lista
            </label>
            <select
              id={`t-grp-${proposal.id}`}
              value={String(draft.list_group ?? "generale")}
              onChange={(e) => updateDraft("list_group", e.target.value)}
              className="min-h-11 w-full rounded-xl border border-[var(--mimir-border)] bg-[var(--mimir-surface-2)] px-3 text-sm"
            >
              <option value="spesa">spesa</option>
              <option value="casa">casa</option>
              <option value="lavoro">lavoro</option>
              <option value="generale">generale</option>
            </select>
          </div>
          <div>
            <label htmlFor={`t-person-${proposal.id}`} className="mb-1 block text-xs font-semibold text-[var(--mimir-muted)]">
              Persona collegata
            </label>
            <select
              id={`t-person-${proposal.id}`}
              value={String(draft.person_id ?? "")}
              onChange={(e) => updateDraft("person_id", e.target.value || null)}
              className="min-h-11 w-full rounded-xl border border-[var(--mimir-border)] bg-[var(--mimir-surface-2)] px-3 text-sm"
            >
              <option value="">Nessuna</option>
              {people.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.display_name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor={`t-due-${proposal.id}`} className="mb-1 block text-xs font-semibold text-[var(--mimir-muted)]">
              Scadenza (entro il)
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
              className="min-h-11 w-full rounded-xl border border-[var(--mimir-border)] bg-[var(--mimir-surface-2)] px-3 text-sm"
            />
          </div>
          <div>
            <label htmlFor={`t-notes-${proposal.id}`} className="mb-1 block text-xs font-semibold text-[var(--mimir-muted)]">
              Note
            </label>
            <input
              id={`t-notes-${proposal.id}`}
              type="text"
              value={String(draft.notes ?? "")}
              onChange={(e) => updateDraft("notes", e.target.value || null)}
              className="min-h-11 w-full rounded-xl border border-[var(--mimir-border)] bg-[var(--mimir-surface-2)] px-3 text-sm"
            />
          </div>
        </div>
      ) : null}

      {proposal.target_table === "ideas" ? (
        <div className="space-y-3">
          <div>
            <label htmlFor={`i-title-${proposal.id}`} className="mb-1 block text-xs font-semibold text-[var(--mimir-muted)]">
              Titolo idea
            </label>
            <input
              id={`i-title-${proposal.id}`}
              type="text"
              value={String(draft.title ?? "")}
              onChange={(e) => updateDraft("title", e.target.value)}
              className="min-h-11 w-full rounded-xl border border-[var(--mimir-border)] bg-[var(--mimir-surface-2)] px-3 text-sm"
            />
          </div>
          <div>
            <label htmlFor={`i-crit-${proposal.id}`} className="mb-1 block text-xs font-semibold text-[var(--mimir-muted)]">
              Valutazione critica AI
            </label>
            <textarea
              id={`i-crit-${proposal.id}`}
              rows={2}
              value={String(draft.ai_critique ?? "")}
              onChange={(e) => updateDraft("ai_critique", e.target.value)}
              className="w-full rounded-xl border border-[var(--mimir-border)] bg-[var(--mimir-surface-2)] p-2.5 text-sm"
            />
          </div>
        </div>
      ) : null}

      {proposal.target_table === "records" ? (
        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor={`r-kind-${proposal.id}`} className="mb-1 block text-xs font-semibold text-[var(--mimir-muted)]">
                Tipo record
              </label>
              <select
                id={`r-kind-${proposal.id}`}
                value={String(draft.kind ?? "note")}
                onChange={(e) => updateDraft("kind", e.target.value)}
                className="min-h-11 w-full rounded-xl border border-[var(--mimir-border)] bg-[var(--mimir-surface-2)] px-3 text-sm"
              >
                <option value="gift_given">gift_given</option>
                <option value="gift_idea">gift_idea</option>
                <option value="rant">rant (Sfogo)</option>
                <option value="fact">fact</option>
                <option value="preference">preference</option>
                <option value="note">note</option>
              </select>
            </div>
            <div>
              <label htmlFor={`r-title-${proposal.id}`} className="mb-1 block text-xs font-semibold text-[var(--mimir-muted)]">
                Titolo
              </label>
              <input
                id={`r-title-${proposal.id}`}
                type="text"
                value={String(draft.title ?? "")}
                onChange={(e) => updateDraft("title", e.target.value)}
                className="min-h-11 w-full rounded-xl border border-[var(--mimir-border)] bg-[var(--mimir-surface-2)] px-3 text-sm"
              />
            </div>
          </div>
          <div>
            <label htmlFor={`r-sum-${proposal.id}`} className="mb-1 block text-xs font-semibold text-[var(--mimir-muted)]">
              Verbale / Riassunto
            </label>
            <textarea
              id={`r-sum-${proposal.id}`}
              rows={2}
              value={String(draft.summary ?? "")}
              onChange={(e) => updateDraft("summary", e.target.value)}
              className="w-full rounded-xl border border-[var(--mimir-border)] bg-[var(--mimir-surface-2)] p-2.5 text-sm"
            />
          </div>
          {Array.isArray(draft.people) && draft.people.length > 0 ? (
            <p className="text-xs text-[var(--mimir-muted)]">
              Persone:{" "}
              {(draft.people as Array<{ person_name?: string; person_id?: string; role?: string }>)
                .map((p) => `${p.person_name || p.person_id || "Sconosciuto"} (${p.role || "subject"})`)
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
          className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-[var(--mimir-border)] px-4 text-sm font-semibold text-rose-500 hover:bg-rose-500/10 disabled:opacity-50"
        >
          <X className="h-4 w-4" />
          <span>Scarta</span>
        </button>
        <button
          type="button"
          onClick={handleApprove}
          disabled={busy}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-emerald-600 px-5 text-sm font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
        >
          <Check className="h-4 w-4" />
          <span>{dirty ? "Salva & Approva" : "Approva"}</span>
        </button>
      </div>
    </article>
  );
}

export function InboxView() {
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
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold">Inbox Conferme &amp; Alert</h1>
          <p className="text-sm text-[var(--mimir-muted)]">
            Eventi Calendar, persone nuove/ambigue ed elementi con alert attendono il tuo OK.
          </p>
        </div>

        {proposals.length > 0 ? (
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
            className="inline-flex min-h-12 items-center gap-2 rounded-xl bg-emerald-600 px-4 text-sm font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
          >
            <CheckCheck className="h-4 w-4" />
            <span>Approva tutto ({proposals.length})</span>
          </button>
        ) : null}
      </div>

      {stagingQuery.isLoading ? (
        <div className="rounded-2xl border border-[var(--mimir-border)] bg-[var(--mimir-surface)] p-6 text-sm text-[var(--mimir-muted)]">
          Caricamento Inbox...
        </div>
      ) : proposals.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[var(--mimir-border)] p-10 text-center text-sm text-[var(--mimir-muted)]">
          Inbox vuota! Nessuna proposta o alert in attesa di conferma.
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
        title="Confermi Approva tutto?"
      >
        <p className="text-sm text-[var(--mimir-muted)]">
          Alcune proposte in Inbox hanno degli <strong>alert attivi</strong> (possibili regali duplicati,
          conflitti calendario o omonimi). Vuoi approvarle comunque tutte insieme?
        </p>
        <div className="mt-5 flex justify-end gap-2.5">
          <button
            type="button"
            autoFocus
            onClick={() => setConfirmApproveAllOpen(false)}
            className="min-h-11 rounded-xl border border-[var(--mimir-border)] px-4 text-sm font-semibold"
          >
            Annulla
          </button>
          <button
            type="button"
            onClick={() => approveAllMutation.mutate()}
            disabled={approveAllMutation.isPending}
            className="min-h-11 rounded-xl bg-emerald-600 px-4 text-sm font-semibold text-white hover:bg-emerald-500"
          >
            Approva comunque tutto
          </button>
        </div>
      </ModalDialog>
    </div>
  );
}
