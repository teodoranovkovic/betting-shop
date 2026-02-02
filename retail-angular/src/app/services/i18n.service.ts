import { Injectable } from '@angular/core';
import { BehaviorSubject } from 'rxjs';
import {
  AppLanguage,
  DEFAULT_LANGUAGE,
  LANGUAGE_STORAGE_KEY,
  TRANSLATIONS,
  TranslationParams
} from '../i18n/translations';

@Injectable({
  providedIn: 'root'
})
export class I18nService {
  private readonly langSubject = new BehaviorSubject<AppLanguage>(this.getInitialLanguage());
  readonly lang$ = this.langSubject.asObservable();

  get language(): AppLanguage {
    return this.langSubject.value;
  }

  setLanguage(lang: AppLanguage): void {
    if (lang === this.langSubject.value) return;
    this.langSubject.next(lang);
    this.safeStoreLanguage(lang);
  }

  toggleLanguage(): void {
    this.setLanguage(this.language === 'sr' ? 'en' : 'sr');
  }

  /**
   * Translate a key using current language.
   * - Falls back to English
   * - Falls back to key itself
   * - Supports simple {param} interpolation
   */
  t(key: string, params?: TranslationParams): string {
    const lang = this.language;
    const raw =
      TRANSLATIONS[lang]?.[key]
      ?? TRANSLATIONS.en?.[key]
      ?? key;

    if (!params) return raw;

    return raw.replace(/\{(\w+)\}/g, (_match, group: string) => {
      const value = params[group];
      return value === null || value === undefined ? '' : String(value);
    });
  }

  private getInitialLanguage(): AppLanguage {
    const stored = this.safeGetStoredLanguage();
    if (stored) return stored;

    // Best-effort guess from browser language.
    try {
      const navLang = (typeof navigator !== 'undefined' ? navigator.language : '') || '';
      if (navLang.toLowerCase().startsWith('sr')) return 'sr';
      if (navLang.toLowerCase().startsWith('en')) return 'en';
    } catch {
      // ignore
    }

    return DEFAULT_LANGUAGE;
  }

  private safeGetStoredLanguage(): AppLanguage | null {
    try {
      const raw = localStorage.getItem(LANGUAGE_STORAGE_KEY);
      return raw === 'sr' || raw === 'en' ? raw : null;
    } catch {
      return null;
    }
  }

  private safeStoreLanguage(lang: AppLanguage): void {
    try {
      localStorage.setItem(LANGUAGE_STORAGE_KEY, lang);
    } catch {
      // ignore
    }
  }
}
