import assert from 'node:assert/strict';
import test from 'node:test';
import {
  clearAllLocalData,
  CONSENT_STORAGE_KEY,
  FUNCTIONAL_PREFS_STORAGE_KEY,
  loadConsentPreferences,
  loadFunctionalGamePrefs,
  saveConsentPreferences,
  saveFunctionalGamePrefs,
} from './consentStorage.ts';

function setupMockBrowser(gpc = false) {
  const store = new Map<string, string>();
  const mockWindow = {
    localStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
    },
  };
  Object.defineProperty(globalThis, 'window', { value: mockWindow, configurable: true });
  Object.defineProperty(globalThis, 'navigator', {
    value: { globalPrivacyControl: gpc, doNotTrack: gpc ? '1' : '0' },
    configurable: true,
  });
  return store;
}

test('opt-in consent gates functional localStorage and withdrawal purges saved prefs', () => {
  const store = setupMockBrowser(false);

  const initial = loadConsentPreferences();
  assert.equal(initial.decided, false);
  assert.equal(initial.functional, false);

  // Saving functional prefs before consent must do nothing
  saveFunctionalGamePrefs(initial, { character: 'girl', muted: true });
  assert.equal(store.has(FUNCTIONAL_PREFS_STORAGE_KEY), false);

  // Grant opt-in consent
  const granted = saveConsentPreferences(true);
  assert.equal(granted.decided, true);
  assert.equal(granted.functional, true);
  saveFunctionalGamePrefs(granted, { character: 'girl', muted: true });
  assert.deepEqual(loadFunctionalGamePrefs(granted), { character: 'girl', muted: true });

  // Withdraw consent -> removes functional prefs immediately
  const rejected = saveConsentPreferences(false);
  assert.equal(rejected.decided, true);
  assert.equal(rejected.functional, false);
  assert.equal(store.has(FUNCTIONAL_PREFS_STORAGE_KEY), false);

  // Clear all local data -> removes consent key too
  const cleared = clearAllLocalData();
  assert.equal(cleared.decided, false);
  assert.equal(store.has(CONSENT_STORAGE_KEY), false);
});

test('Global Privacy Control (GPC) enforces functional storage off by default', () => {
  setupMockBrowser(true);
  const consent = saveConsentPreferences(true);
  assert.equal(consent.gpcDetected, true);
  // loadConsentPreferences enforces gpcDetected => functional: false
  const reloaded = loadConsentPreferences();
  assert.equal(reloaded.gpcDetected, true);
  assert.equal(reloaded.functional, false);
});
