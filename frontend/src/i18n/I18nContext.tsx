import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { api } from "../lib/api";
import {
  formatAgendaDayGroup,
  formatTaskDue,
  type AgendaDayGroup,
  type TaskDueTone,
} from "../lib/format";
import type { IdeaStatus, LanguageCode, ListGroup } from "../types/api";
import { de } from "./de";
import { en, type TranslationKey } from "./en";
import { es } from "./es";
import { fr } from "./fr";
import { it } from "./it";
import { ja } from "./ja";
import { LOCALE_BY_LANG } from "./types";

const LANG_STORAGE_KEY = "mimir_lang";

const DICTS = { en, it, es, fr, de, ja } as const;

function isSupportedLang(val: unknown): val is LanguageCode {
  return val === "en" || val === "it" || val === "es" || val === "fr" || val === "de" || val === "ja";
}

function readStoredLanguage(): LanguageCode {
  try {
    const raw = window.localStorage.getItem(LANG_STORAGE_KEY);
    if (isSupportedLang(raw)) return raw;
  } catch {
    // ignore storage access issues
  }
  return "en";
}

function writeStoredLanguage(lang: LanguageCode): void {
  try {
    window.localStorage.setItem(LANG_STORAGE_KEY, lang);
  } catch {
    // ignore storage access issues
  }
}

interface I18nContextValue {
  lang: LanguageCode;
  locale: string;
  isSavingLanguage: boolean;
  setLang: (next: LanguageCode) => void;
  hydrateLanguage: (remoteLang: LanguageCode) => void;
  t: (key: TranslationKey, params?: Record<string, string | number>) => string;
  listGroupLabel: (group: ListGroup | string) => string;
  recordKindLabel: (kind: string) => string;
  ideaStatusLabel: (status: IdeaStatus | string) => string;
  alertTypeLabel: (type: string) => string;
  personRoleLabel: (role: string) => string;
  stagingTableLabel: (table: string) => string;
  stagingActionLabel: (action: string) => string;
  recordingTableLabel: (table: string) => string;
  formatTaskDueLocalized: (
    iso: string | null | undefined,
    isCompleted?: boolean
  ) => { label: string; tone: TaskDueTone } | null;
  formatAgendaDayGroupLocalized: (iso: string) => AgendaDayGroup;
}

const I18nContext = createContext<I18nContextValue | null>(null);

export function I18nProvider({
  isAuthenticated,
  children,
}: {
  isAuthenticated: boolean;
  children: ReactNode;
}) {
  const [lang, setLangState] = useState<LanguageCode>(() => readStoredLanguage());
  const [isSavingLanguage, setIsSavingLanguage] = useState(false);

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === LANG_STORAGE_KEY && isSupportedLang(e.newValue)) {
        setLangState(e.newValue);
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  const setLang = useCallback(
    (next: LanguageCode) => {
      setLangState(next);
      writeStoredLanguage(next);
      if (isAuthenticated) {
        setIsSavingLanguage(true);
        void api
          .updateSettings({ language: next })
          .catch(() => undefined)
          .finally(() => setIsSavingLanguage(false));
      }
    },
    [isAuthenticated]
  );

  const hydrateLanguage = useCallback((remoteLang: LanguageCode) => {
    if (!isSupportedLang(remoteLang)) return;
    setLangState((prev) => {
      if (prev === remoteLang) return prev;
      writeStoredLanguage(remoteLang);
      return remoteLang;
    });
  }, []);

  const t = useCallback(
    (key: TranslationKey, params?: Record<string, string | number>): string => {
      const dict = DICTS[lang] ?? en;
      let template = dict[key] ?? en[key];
      if (!params) return template;
      for (const [k, v] of Object.entries(params)) {
        template = template.replaceAll(`{${k}}`, String(v));
      }
      return template;
    },
    [lang]
  );

  const listGroupLabel = useCallback(
    (group: ListGroup | string): string => {
      switch (group) {
        case "groceries":
        case "spesa":
          return t("tasks_groupGroceries");
        case "home":
        case "casa":
          return t("tasks_groupHome");
        case "work":
        case "lavoro":
          return t("tasks_groupWork");
        case "general":
        case "generale":
          return t("tasks_groupGeneral");
        default:
          return group;
      }
    },
    [t]
  );

  const recordKindLabel = useCallback(
    (kind: string): string => {
      switch (kind) {
        case "note":
          return t("record_kindNote");
        case "fact":
          return t("record_kindFact");
        case "preference":
          return t("record_kindPreference");
        case "gift_given":
          return t("record_kindGiftGiven");
        case "gift_idea":
          return t("record_kindGiftIdea");
        case "rant":
          return t("record_kindRant");
        default:
          return kind;
      }
    },
    [t]
  );

  const ideaStatusLabel = useCallback(
    (status: IdeaStatus | string): string => {
      switch (status) {
        case "active":
          return t("ideas_statusActive");
        case "parked":
          return t("ideas_statusParked");
        case "done":
          return t("ideas_statusDone");
        case "dropped":
          return t("ideas_statusDropped");
        default:
          return status;
      }
    },
    [t]
  );

  const alertTypeLabel = useCallback(
    (type: string): string => {
      switch (type) {
        case "duplicate_gift":
          return t("inbox_alertDuplicateGift");
        case "calendar_conflict":
          return t("inbox_alertCalendarConflict");
        case "recurring_rant":
          return t("inbox_alertRecurringRant");
        case "duplicate_item":
          return t("inbox_alertDuplicateItem");
        case "ambiguous_person":
          return t("inbox_alertAmbiguousPerson");
        case "sentiment_update":
          return t("inbox_alertSentimentUpdate");
        default:
          return type;
      }
    },
    [t]
  );

  const personRoleLabel = useCallback(
    (role: string): string => {
      switch (role) {
        case "subject":
          return t("inbox_roleSubject");
        case "recipient":
          return t("inbox_roleRecipient");
        case "mentioned":
          return t("inbox_roleMentioned");
        case "giver":
          return t("inbox_roleGiver");
        default:
          return role;
      }
    },
    [t]
  );

  const stagingTableLabel = useCallback(
    (table: string): string => {
      switch (table) {
        case "people":
          return t("inbox_tablePeople");
        case "events":
          return t("inbox_tableEvents");
        case "tasks":
          return t("inbox_tableTasks");
        case "ideas":
          return t("inbox_tableIdeas");
        case "records":
          return t("inbox_tableRecords");
        default:
          return table;
      }
    },
    [t]
  );

  const stagingActionLabel = useCallback(
    (action: string): string => {
      switch (action) {
        case "create":
          return t("inbox_actionCreate");
        case "update":
          return t("inbox_actionUpdate");
        case "merge_person":
          return t("inbox_actionMergePerson");
        default:
          return action;
      }
    },
    [t]
  );

  const recordingTableLabel = useCallback(
    (table: string): string => {
      switch (table) {
        case "tasks":
          return t("home_tableTasks");
        case "ideas":
          return t("home_tableIdeas");
        case "records":
          return t("home_tableRecords");
        default:
          return table;
      }
    },
    [t]
  );

  const locale = LOCALE_BY_LANG[lang] ?? "en-US";

  const formatTaskDueLocalized = useCallback(
    (iso: string | null | undefined, isCompleted = false) =>
      formatTaskDue(iso, isCompleted, locale, {
        dueToday: (time) => t("tasks_dueToday", { time }),
        dueTomorrow: (time) => t("tasks_dueTomorrow", { time }),
        dueByDate: (date, time) => t("tasks_dueByDate", { date, time }),
        overdueDate: (date, time) => t("tasks_overdueDate", { date, time }),
      }),
    [locale, t]
  );

  const formatAgendaDayGroupLocalized = useCallback(
    (iso: string) =>
      formatAgendaDayGroup(iso, locale, {
        today: t("common_today"),
        tomorrow: t("common_tomorrow"),
        yesterday: t("common_yesterday"),
      }),
    [locale, t]
  );

  const value = useMemo<I18nContextValue>(
    () => ({
      lang,
      locale,
      isSavingLanguage,
      setLang,
      hydrateLanguage,
      t,
      listGroupLabel,
      recordKindLabel,
      ideaStatusLabel,
      alertTypeLabel,
      personRoleLabel,
      stagingTableLabel,
      stagingActionLabel,
      recordingTableLabel,
      formatTaskDueLocalized,
      formatAgendaDayGroupLocalized,
    }),
    [
      lang,
      locale,
      isSavingLanguage,
      setLang,
      hydrateLanguage,
      t,
      listGroupLabel,
      recordKindLabel,
      ideaStatusLabel,
      alertTypeLabel,
      personRoleLabel,
      stagingTableLabel,
      stagingActionLabel,
      recordingTableLabel,
      formatTaskDueLocalized,
      formatAgendaDayGroupLocalized,
    ]
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error("useI18n must be used within I18nProvider");
  return ctx;
}
