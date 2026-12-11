import { useState, type FormEvent } from "react";
import { Eye, EyeOff, Lock } from "lucide-react";

interface LoginViewProps {
  isOnline: boolean;
  onLogin: (password: string) => Promise<void>;
}

export function LoginView({ isOnline, onLogin }: LoginViewProps) {
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!password) return;
    setSubmitting(true);
    setError(null);
    try {
      await onLogin(password);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Credenziali non valide");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-dvh flex-col items-center justify-center bg-[var(--mimir-bg)] px-4 py-8">
      <div className="w-full max-w-sm rounded-3xl border border-[var(--mimir-border)] bg-[var(--mimir-surface)] p-6 shadow-xl">
        <div className="mb-6 flex items-center justify-between gap-2">
          <div className="flex items-center gap-3">
            <img src="/icons/icon-v2.svg" alt="" className="h-10 w-10 rounded-lg" />
            <div>
              <h1 className="font-display text-2xl leading-tight tracking-wide text-[var(--mimir-text)]">
                M.I.M.I.R.
              </h1>
              <p className="text-xs text-[var(--mimir-muted)]">Personal Memory Hub</p>
            </div>
          </div>

          <span
            className={`inline-flex items-center gap-2 rounded-full border border-[var(--mimir-border)] bg-[var(--mimir-well)] px-2.5 py-1 text-xs font-medium ${
              isOnline ? "text-[var(--mimir-muted)]" : "text-[var(--mimir-danger)]"
            }`}
          >
            <span
              aria-hidden="true"
              className={`h-2 w-2 rounded-full ${
                isOnline
                  ? "bg-[var(--mimir-success)] shadow-[0_0_8px_var(--mimir-success)]"
                  : "bg-[var(--mimir-danger)]"
              }`}
            />
            {isOnline ? "Casa Online" : "Casa Offline"}
          </span>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="mimir-password" className="block text-sm font-medium">
              Password o PIN personale
            </label>
            <div className="relative flex items-center">
              <Lock className="pointer-events-none absolute left-3.5 h-4 w-4 text-[var(--mimir-muted)]" />
              <input
                id="mimir-password"
                name="password"
                type={showPassword ? "text" : "password"}
                autoComplete="current-password"
                enterKeyHint="done"
                required
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (error) setError(null);
                }}
                placeholder="Inserisci password..."
                className="mimir-input min-h-12 w-full rounded-xl pl-10 pr-12"
              />
              <button
                type="button"
                aria-pressed={showPassword}
                aria-label={showPassword ? "Nascondi password" : "Mostra password"}
                onClick={() => setShowPassword((v) => !v)}
                className="absolute right-1 inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg text-[var(--mimir-muted)] transition hover:text-[var(--mimir-text)]"
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          {error ? (
            <p
              role="alert"
              aria-live="assertive"
              className="rounded-lg border-l-2 border-[var(--mimir-danger)] bg-[var(--mimir-danger-soft)] px-3 py-2 text-sm text-[var(--mimir-danger)]"
            >
              {error}
            </p>
          ) : null}

          <button
            type="submit"
            disabled={submitting || !isOnline}
            className="min-h-12 w-full rounded-xl bg-[var(--mimir-accent)] px-4 text-sm font-semibold text-[var(--mimir-accent-ink)] transition hover:bg-[var(--mimir-accent-hover)] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {submitting ? "Accesso in corso..." : isOnline ? "Entra" : "Raspberry non raggiungibile"}
          </button>
        </form>
      </div>
    </div>
  );
}
