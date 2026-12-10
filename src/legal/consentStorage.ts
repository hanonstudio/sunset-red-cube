import type { CharacterKind } from '../game/types';

export const CONSENT_STORAGE_KEY = 'sunlit_ruins_consent_v1';
export const FUNCTIONAL_PREFS_STORAGE_KEY = 'sunlit_ruins_prefs_v1';

export interface ConsentPreferences {
  version: number;
  decided: boolean;
  essential: true;
  functional: boolean;
  updatedAt: string | null;
  gpcDetected: boolean;
}

export interface FunctionalGamePrefs {
  character?: CharacterKind;
  muted?: boolean;
}

export function isGpcOrDntEnabled(): boolean {
  if (typeof navigator === 'undefined') return false;
  const nav = navigator as Navigator & { globalPrivacyControl?: boolean };
  return nav.globalPrivacyControl === true || navigator.doNotTrack === '1';
}

export function loadConsentPreferences(): ConsentPreferences {
  const gpcDetected = isGpcOrDntEnabled();
  const fallback: ConsentPreferences = {
    version: 1,
    decided: false,
    essential: true,
    functional: false,
    updatedAt: null,
    gpcDetected,
  };

  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(CONSENT_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<ConsentPreferences>;
    if (typeof parsed !== 'object' || parsed === null || parsed.version !== 1) {
      return fallback;
    }
    return {
      version: 1,
      decided: Boolean(parsed.decided),
      essential: true,
      functional: gpcDetected ? false : Boolean(parsed.functional),
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : null,
      gpcDetected,
    };
  } catch {
    return fallback;
  }
}

export function saveConsentPreferences(functional: boolean): ConsentPreferences {
  const gpcDetected = isGpcOrDntEnabled();
  const next: ConsentPreferences = {
    version: 1,
    decided: true,
    essential: true,
    functional,
    updatedAt: new Date().toISOString(),
    gpcDetected,
  };

  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(CONSENT_STORAGE_KEY, JSON.stringify(next));
      if (!functional) {
        window.localStorage.removeItem(FUNCTIONAL_PREFS_STORAGE_KEY);
      }
    } catch {
      // Storage blocked in restricted contexts
    }
  }
  return next;
}

export function clearAllLocalData(): ConsentPreferences {
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.removeItem(CONSENT_STORAGE_KEY);
      window.localStorage.removeItem(FUNCTIONAL_PREFS_STORAGE_KEY);
    } catch {
      // Ignore restricted storage errors
    }
  }
  return {
    version: 1,
    decided: false,
    essential: true,
    functional: false,
    updatedAt: null,
    gpcDetected: isGpcOrDntEnabled(),
  };
}

export function loadFunctionalGamePrefs(consent: ConsentPreferences): FunctionalGamePrefs | null {
  if (!consent.decided || !consent.functional || typeof window === 'undefined') {
    return null;
  }
  try {
    const raw = window.localStorage.getItem(FUNCTIONAL_PREFS_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<FunctionalGamePrefs>;
    const result: FunctionalGamePrefs = {};
    if (parsed.character === 'boy' || parsed.character === 'girl') {
      result.character = parsed.character;
    }
    if (typeof parsed.muted === 'boolean') {
      result.muted = parsed.muted;
    }
    return result;
  } catch {
    return null;
  }
}

export function saveFunctionalGamePrefs(
  consent: ConsentPreferences,
  prefs: FunctionalGamePrefs,
): void {
  if (!consent.decided || !consent.functional || typeof window === 'undefined') {
    return;
  }
  try {
    const existing = loadFunctionalGamePrefs(consent) ?? {};
    const merged: FunctionalGamePrefs = { ...existing, ...prefs };
    window.localStorage.setItem(FUNCTIONAL_PREFS_STORAGE_KEY, JSON.stringify(merged));
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}
