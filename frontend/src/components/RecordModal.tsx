import { useEffect, useState, type FormEvent } from "react";
import { ModalDialog } from "./ModalDialog";
import type { Person, RecordItem } from "../types/api";

interface RecordModalProps {
  open: boolean;
  onClose: () => void;
  editingRecord: RecordItem | null;
  defaultPersonId?: string;
  allPeople: Person[];
  isPending: boolean;
  onSave: (payload: Record<string, unknown>, editingId?: string) => void;
  idPrefix: string;
}

export function RecordModal({
  open,
  onClose,
  editingRecord,
  defaultPersonId = "",
  allPeople,
  isPending,
  onSave,
  idPrefix,
}: RecordModalProps) {
  const [rKind, setRKind] = useState("note");
  const [rPersonId, setRPersonId] = useState("");
  const [rTitle, setRTitle] = useState("");
  const [rSummary, setRSummary] = useState("");
  const [rDate, setRDate] = useState("");
  const [rAnger, setRAnger] = useState(3);
  const [rOccasion, setROccasion] = useState("");

  useEffect(() => {
    if (!open) return;
    if (editingRecord) {
      setRKind(editingRecord.kind);
      setRPersonId(editingRecord.people[0]?.person_id ?? "");
      setRTitle(editingRecord.title);
      setRSummary(editingRecord.summary ?? "");
      setRDate(editingRecord.occurred_on ?? "");
      setRAnger(Number(editingRecord.attributes?.anger_level ?? 3));
      setROccasion(
        editingRecord.attributes?.occasion ? String(editingRecord.attributes.occasion) : ""
      );
    } else {
      setRKind("note");
      setRPersonId(defaultPersonId);
      setRTitle("");
      setRSummary("");
      setRDate("");
      setRAnger(3);
      setROccasion("");
    }
  }, [defaultPersonId, editingRecord, open]);

  const peopleById = new Map(allPeople.map((p) => [p.id, p]));
  const modalTitle = editingRecord
    ? "Modifica record"
    : rPersonId && peopleById.has(rPersonId)
      ? `Nuovo record per ${peopleById.get(rPersonId)!.display_name}`
      : "Nuovo record / sfogo";

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const attributes: Record<string, unknown> = editingRecord
      ? { ...(editingRecord.attributes || {}) }
      : {};

    if (rKind === "rant") {
      attributes.anger_level = rAnger;
    }
    if (rKind === "gift_given" || rKind === "gift_idea") {
      if (rOccasion.trim()) {
        attributes.occasion = rOccasion.trim();
      } else {
        delete attributes.occasion;
      }
      if (!attributes.item) {
        attributes.item = rTitle.trim();
      }
    }

    const defaultRole = rKind.startsWith("gift") ? "recipient" : "subject";
    const existingRole =
      editingRecord?.people.find((p) => p.person_id === rPersonId)?.role ?? defaultRole;

    onSave(
      {
        kind: rKind,
        title: rTitle.trim(),
        summary: rSummary.trim() || null,
        occurred_on: rDate || null,
        attributes,
        people: rPersonId ? [{ person_id: rPersonId, role: existingRole }] : [],
      },
      editingRecord?.id
    );
  };

  return (
    <ModalDialog open={open} onClose={onClose} title={modalTitle}>
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label htmlFor={`${idPrefix}-person`} className="mb-1.5 block text-sm font-medium">
            Persona collegata (opzionale)
          </label>
          <select
            id={`${idPrefix}-person`}
            value={rPersonId}
            onChange={(e) => setRPersonId(e.target.value)}
            className="mimir-input min-h-12 w-full rounded-xl px-3"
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
            <label htmlFor={`${idPrefix}-kind`} className="mb-1.5 block text-sm font-medium">
              Tipo
            </label>
            <select
              id={`${idPrefix}-kind`}
              value={rKind}
              onChange={(e) => setRKind(e.target.value)}
              className="mimir-input min-h-12 w-full rounded-xl px-3"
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
            <label htmlFor={`${idPrefix}-date`} className="mb-1.5 block text-sm font-medium">
              Data episodio/regalo
            </label>
            <input
              id={`${idPrefix}-date`}
              type="date"
              value={rDate}
              onChange={(e) => setRDate(e.target.value)}
              className="mimir-input font-tabular min-h-12 w-full rounded-xl px-3"
            />
          </div>
        </div>

        <div>
          <label htmlFor={`${idPrefix}-title`} className="mb-1.5 block text-sm font-medium">
            Titolo
          </label>
          <input
            id={`${idPrefix}-title`}
            type="text"
            required
            autoFocus
            value={rTitle}
            onChange={(e) => setRTitle(e.target.value)}
            className="mimir-input min-h-12 w-full rounded-xl px-3"
          />
        </div>

        {rKind === "rant" ? (
          <div>
            <label
              htmlFor={`${idPrefix}-anger`}
              className="mb-1.5 flex items-center justify-between text-sm font-medium"
            >
              <span>Livello rabbia</span>
              <span className="font-tabular text-xs font-semibold text-[var(--mimir-danger)]">
                {rAnger}/5
              </span>
            </label>
            <input
              id={`${idPrefix}-anger`}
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
            <label htmlFor={`${idPrefix}-occ`} className="mb-1.5 block text-sm font-medium">
              Occasione (es. Compleanno, Natale)
            </label>
            <input
              id={`${idPrefix}-occ`}
              type="text"
              value={rOccasion}
              onChange={(e) => setROccasion(e.target.value)}
              className="mimir-input min-h-12 w-full rounded-xl px-3"
            />
          </div>
        ) : null}

        <div>
          <label htmlFor={`${idPrefix}-summary`} className="mb-1.5 block text-sm font-medium">
            Dettagli / Verbale
          </label>
          <textarea
            id={`${idPrefix}-summary`}
            rows={2}
            value={rSummary}
            onChange={(e) => setRSummary(e.target.value)}
            className="mimir-input w-full rounded-xl p-3"
          />
        </div>

        <div className="flex justify-end gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="min-h-11 rounded-xl border border-[var(--mimir-border)] px-4 text-sm font-semibold text-[var(--mimir-text)] transition hover:bg-[var(--mimir-surface-2)]"
          >
            Annulla
          </button>
          <button
            type="submit"
            disabled={isPending}
            className="min-h-11 rounded-xl bg-[var(--mimir-accent)] px-5 text-sm font-semibold text-[var(--mimir-accent-ink)] transition hover:bg-[var(--mimir-accent-hover)] disabled:opacity-50"
          >
            {editingRecord ? "Salva modifiche" : "Salva"}
          </button>
        </div>
      </form>
    </ModalDialog>
  );
}
