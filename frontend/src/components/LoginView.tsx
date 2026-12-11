import { useState, type FormEvent } from "react";
import { Eye, EyeOff, Globe, Lock } from "lucide-react";
import { useI18n } from "../i18n/I18nContext";
import { LANGUAGE_OPTIONS } from "../i18n/types";
import type { LanguageCode } from "../types/api";

interface LoginViewProps {
  isOnline: boolean;
  onLogin: (password: string) => Promise<void>;
}

export function LoginView({ isOnline, onLogin }: LoginViewProps) {
  const { lang, setLang, t } = useI18n();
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
      setError(err instanceof Error ? err.message : t("auth_invalidCredentials"));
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
              <p className="text-xs text-[var(--mimir-muted)]">{t("auth_subtitle")}</p>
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
            {isOnline ? t("nav_onlineShort") : t("nav_offlineShort")}
          </span>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="mimir-password" className="block text-sm font-medium">
              {t("auth_passwordLabel")}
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
                placeholder={t("auth_passwordPlaceholder")}
                className="mimir-input min-h-12 w-full rounded-xl pl-10 pr-12"
              />
              <button
                type="button"
                aria-pressed={showPassword}
                aria-label={showPassword ? t("auth_hidePassword") : t("auth_showPassword")}
                onClick={() => setShowPassword((v) => !v)}
                className="absolute right-1 inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg text-[var(--mimir-muted)] transition hover:text-[var(--mimir-text)]"
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          {!isOnline ? (
            <p className="rounded-lg border-l-2 border-[var(--mimir-warning)] bg-[var(--mimir-warning-soft)] px-3 py-2 text-xs text-[var(--mimir-warning)]">
              {t("auth_offlineWarning")}
            </p>
          ) : null}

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
            {submitting
              ? t("auth_signingIn")
              : isOnline
                ? t("auth_signIn")
                : t("nav_offlineShort")}
          </button>
        </form>

        <div className="mt-5 flex items-center justify-end gap-2 border-t border-[var(--mimir-border-subtle)] pt-3">
          <Globe className="h-3.5 w-3.5 text-[var(--mimir-muted)]" aria-hidden="true" />
          <select
            aria-label={t("personalize_langTitle")}
            value={lang}
            onChange={(e) => setLang(e.target.value as LanguageCode)}
            className="mimir-input min-h-9 rounded-lg px-2.5 text-xs"
          >
            {LANGUAGE_OPTIONS.map((opt) => (
              <option key={opt.code} value={opt.code}>
                {opt.nativeName}
              </option>
            ))}
          </select>
        </div>
      </div>
    </div>
  );
}
