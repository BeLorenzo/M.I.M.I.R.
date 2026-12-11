import type { LanguageCode } from "../types/api";

export interface LanguageOption {
  code: LanguageCode;
  nativeName: string;
  englishName: string;
  locale: string;
}

export const LANGUAGE_OPTIONS: LanguageOption[] = [
  { code: "en", nativeName: "English", englishName: "English", locale: "en-US" },
  { code: "it", nativeName: "Italiano", englishName: "Italian", locale: "it-IT" },
  { code: "es", nativeName: "Español", englishName: "Spanish", locale: "es-ES" },
  { code: "fr", nativeName: "Français", englishName: "French", locale: "fr-FR" },
  { code: "de", nativeName: "Deutsch", englishName: "German", locale: "de-DE" },
  { code: "ja", nativeName: "日本語", englishName: "Japanese", locale: "ja-JP" },
];

export const LOCALE_BY_LANG: Record<LanguageCode, string> = {
  en: "en-US",
  it: "it-IT",
  es: "es-ES",
  fr: "fr-FR",
  de: "de-DE",
  ja: "ja-JP",
};
