import { Edit3, Flame, Gift, StickyNote, Trash2, User } from "lucide-react";
import { formatDate } from "../lib/format";
import type { Person, RecordItem } from "../types/api";

interface RecordCardProps {
  rec: RecordItem;
  peopleById: Map<string, Person>;
  onDelete: (id: string) => void;
  onEdit?: (rec: RecordItem) => void;
  showLinkedPeople?: boolean;
  onOpenPerson?: (personId: string) => void;
}

export function RecordCard({
  rec,
  peopleById,
  onDelete,
  onEdit,
  showLinkedPeople = false,
  onOpenPerson,
}: RecordCardProps) {
  const isGift = rec.kind === "gift_given" || rec.kind === "gift_idea";
  const isRant = rec.kind === "rant";
  const anger = Number(rec.attributes?.anger_level ?? 0);
  const coolDown = rec.attributes?.cool_down_action
    ? String(rec.attributes.cool_down_action)
    : null;
  const occasion = rec.attributes?.occasion ? String(rec.attributes.occasion) : null;

  return (
    <div className="rounded-2xl border border-[var(--mimir-border)] bg-[var(--mimir-surface-2)] p-3.5">
      <div className="flex items-start justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          {isGift ? (
            <Gift className="h-4 w-4 text-emerald-400" />
          ) : isRant ? (
            <Flame className="h-4 w-4 text-rose-500" />
          ) : (
            <StickyNote className="h-4 w-4 text-sky-400" />
          )}
          <span className="text-xs font-bold uppercase text-[var(--mimir-muted)]">{rec.kind}</span>
          {occasion ? (
            <span className="rounded-full bg-[var(--mimir-surface)] px-2 py-0.5 text-[11px] text-[var(--mimir-muted)]">
              {occasion}
            </span>
          ) : null}
          {rec.occurred_on ? (
            <span className="text-xs text-[var(--mimir-muted)]">· {formatDate(rec.occurred_on)}</span>
          ) : null}
        </div>
        <div className="flex shrink-0 items-center gap-0.5">
          {onEdit ? (
            <button
              type="button"
              onClick={() => onEdit(rec)}
              aria-label={`Modifica ${rec.title}`}
              className="inline-flex min-h-10 min-w-10 items-center justify-center rounded-lg text-[var(--mimir-muted)] hover:bg-[var(--mimir-surface)] hover:text-[var(--mimir-text)]"
            >
              <Edit3 className="h-3.5 w-3.5" />
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => onDelete(rec.id)}
            aria-label={`Elimina ${rec.title}`}
            className="inline-flex min-h-10 min-w-10 items-center justify-center rounded-lg text-[var(--mimir-muted)] hover:text-rose-500"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <p className="mt-1 font-semibold">{rec.title}</p>
      {rec.summary ? (
        <p className="mt-1 text-sm leading-relaxed text-[var(--mimir-muted)]">{rec.summary}</p>
      ) : null}

      {showLinkedPeople && rec.people.length > 0 ? (
        <div className="mt-2.5 flex flex-wrap gap-1.5">
          {rec.people.map((link) => {
            const person = peopleById.get(link.person_id);
            const label = `${person ? person.display_name : link.person_id} (${link.role})`;
            if (onOpenPerson) {
              return (
                <button
                  key={`${link.person_id}-${link.role}`}
                  type="button"
                  onClick={() => onOpenPerson(link.person_id)}
                  className="inline-flex min-h-8 items-center gap-1.5 rounded-full border border-[var(--mimir-border)] bg-[var(--mimir-surface)] px-2.5 py-0.5 text-xs font-medium text-[var(--mimir-text)] hover:border-[var(--mimir-accent)] hover:text-[var(--mimir-accent)]"
                >
                  <User className="h-3 w-3 text-[var(--mimir-accent)]" />
                  <span>{label}</span>
                </button>
              );
            }
            return (
              <span
                key={`${link.person_id}-${link.role}`}
                className="inline-flex items-center gap-1.5 rounded-full bg-[var(--mimir-surface)] px-2.5 py-0.5 text-xs font-medium"
              >
                <User className="h-3 w-3 text-[var(--mimir-muted)]" />
                <span>{label}</span>
              </span>
            );
          })}
        </div>
      ) : null}

      {isRant && anger > 0 ? (
        <div className="mt-2.5 space-y-1.5">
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
}
