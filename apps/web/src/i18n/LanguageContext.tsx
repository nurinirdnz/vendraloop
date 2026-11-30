import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { en, type TranslationDictionary } from "./en";
import { ms } from "./ms";

export type LanguageCode = "en" | "ms";

interface LanguageContextValue {
  language: LanguageCode;
  setLanguage: (lang: LanguageCode) => void;
  t: TranslationDictionary;
}

const LanguageContext = createContext<LanguageContextValue | null>(null);

const DICTIONARIES: Record<LanguageCode, TranslationDictionary> = { en, ms };

interface LanguageProviderProps {
  initialLanguage?: LanguageCode;
  children: ReactNode;
}

/**
 * Provides bilingual English (`en`) and Bahasa Melayu (`ms`) copy and keeps
 * `<html lang="...">` synchronised for accessibility and screen readers.
 */
export function LanguageProvider({
  initialLanguage = "en",
  children,
}: LanguageProviderProps) {
  const [language, setLanguage] = useState<LanguageCode>(initialLanguage);

  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);

  return (
    <LanguageContext.Provider value={{ language, setLanguage, t: DICTIONARIES[language] }}>
      {children}
    </LanguageContext.Provider>
  );
}

/**
 * Returns the active language code, setter, and typed translation dictionary.
 */
export function useLanguage(): LanguageContextValue {
  const ctx = useContext(LanguageContext);
  if (!ctx) {
    throw new Error("useLanguage must be used within a LanguageProvider.");
  }
  return ctx;
}
