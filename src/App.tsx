/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useRef, useState } from 'react';
import { CookieConsentBanner } from './components/CookieConsentBanner';
import { GameHud } from './components/GameHud';
import { type LegalTab, LegalModal } from './components/LegalModal';
import { PauseModal } from './components/PauseModal';
import { TitleOverlay } from './components/TitleOverlay';
import { RuinsGameEngine } from './game/RuinsGameEngine';
import { normalizeFourCharCode } from './game/peerMultiplayer';
import { LOBSTER_SPAWN_DELAY } from './game/rules';
import type { CharacterKind, GamePhase, HudSnapshot, RoomMode } from './game/types';
import {
  clearAllLocalData,
  type ConsentPreferences,
  loadConsentPreferences,
  loadFunctionalGamePrefs,
  saveConsentPreferences,
  saveFunctionalGamePrefs,
} from './legal/consentStorage';

function getInitialPhase(): GamePhase {
  if (typeof window !== 'undefined') {
    const params = new URLSearchParams(window.location.search);
    if (params.get('autostart') === '1') return 'playing';
  }
  return 'title';
}

function getInitialChar(): CharacterKind {
  if (typeof window !== 'undefined') {
    const params = new URLSearchParams(window.location.search);
    if (params.get('char') === 'girl') return 'girl';
  }
  return 'boy';
}

function getInitialPeerRoom(): string {
  if (typeof window !== 'undefined') {
    const params = new URLSearchParams(window.location.search);
    return normalizeFourCharCode(params.get('peer') ?? '');
  }
  return '';
}

function getInitialRoomMode(): RoomMode {
  return getInitialPeerRoom().length === 4 ? 'multiplayer' : 'ai';
}

const initialChar = getInitialChar();

const INITIAL_HUD: HudSnapshot = {
  phase: getInitialPhase(),
  stonesFound: 0,
  totalStones: 8,
  tallestStack: 1,
  carryingStone: false,
  standingOnStone: false,
  cairnAchieved: false,
  muted: false,
  interactHint: { mode: 'none', label: '' },
  character: initialChar,
  playerName: initialChar === 'girl' ? 'Girl' : 'Boy',
  roomCode: getInitialPeerRoom(),
  roomMode: getInitialRoomMode(),
  playerCount: 1,
  connected: false,
  remotePlayers: [],
  hp: 10,
  maxHp: 10,
  leftHandDucks: 0,
  rightHandDucks: 0,
  opponentHp: null,
  opponentName: null,
  opponentIsBot: false,
  winnerName: null,
  ducksInPonds: 8,
  localScore: 0,
  opponentScore: 0,
  peerStatus: 'idle',
  peerError: null,
  peerRole: null,
  lobsterHp: null,
  lobsterMaxHp: 20,
  lobsterPhase: null,
  lobsterSpawnSeconds: LOBSTER_SPAWN_DELAY,
  lobsterDefeats: 0,
};

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<RuinsGameEngine | null>(null);
  const [phase, setPhase] = useState<GamePhase>(getInitialPhase);
  const [hud, setHud] = useState<HudSnapshot>(INITIAL_HUD);
  const [consent, setConsent] = useState<ConsentPreferences>(() => loadConsentPreferences());
  const [legalTab, setLegalTab] = useState<LegalTab | null>(null);

  useEffect(() => {
    document.body.dataset.state = phase;
  }, [phase]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const initialPhase = getInitialPhase();
    const engine = new RuinsGameEngine(
      container,
      initialPhase,
      (snapshot) => {
        setHud(snapshot);
      },
      (nextPhase) => {
        setPhase(nextPhase);
        document.body.dataset.state = nextPhase;
      },
    );
    engineRef.current = engine;
    document.body.dataset.state = initialPhase;

    // Apply optional saved preferences only if user previously opted in
    const savedConsent = loadConsentPreferences();
    const savedPrefs = loadFunctionalGamePrefs(savedConsent);
    if (savedPrefs) {
      const hasUrlChar =
        typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('char');
      if (!hasUrlChar && savedPrefs.character) {
        engine.setCharacter(savedPrefs.character);
      }
      if (savedPrefs.muted) {
        engine.toggleMute();
      }
    }

    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  // Sync optional functional preferences only when user explicitly consented
  useEffect(() => {
    if (consent.decided && consent.functional) {
      saveFunctionalGamePrefs(consent, {
        character: hud.character,
        muted: hud.muted,
      });
    }
  }, [consent, hud.character, hud.muted]);

  const handleSaveConsent = (functional: boolean) => {
    const next = saveConsentPreferences(functional);
    setConsent(next);
    if (next.functional) {
      saveFunctionalGamePrefs(next, {
        character: hud.character,
        muted: hud.muted,
      });
    }
  };

  const handleClearAllData = () => {
    const reset = clearAllLocalData();
    setConsent(reset);
  };

  return (
    <main className="relative w-screen h-screen overflow-hidden bg-[#d5eaf6]">
      {/* Isolated WebGL mount container */}
      <div ref={mountRef} className="fixed inset-0 w-full h-full" />

      {phase === 'title' && (
        <TitleOverlay
          hud={hud}
          onSelectCharacter={(character) => engineRef.current?.setCharacter(character)}
          onPlayVsAi={() => engineRef.current?.playVsAi()}
          onCreatePeerRoom={() => engineRef.current?.createPeerRoom()}
          onJoinPeerRoom={(code) => engineRef.current?.joinPeerRoom(code)}
          onCancelPeer={() => engineRef.current?.cancelPeerRoom()}
          onOpenLegal={(tab) => setLegalTab(tab)}
        />
      )}

      {phase === 'playing' && (
        <GameHud
          hud={hud}
          onToggleMute={() => engineRef.current?.toggleMute()}
          onPause={() => engineRef.current?.pauseGame()}
          onInteract={() => engineRef.current?.triggerInteractAction()}
          onThrowDuck={() => engineRef.current?.triggerThrowDuck()}
          onSwitchCharacter={(character) => engineRef.current?.setCharacter(character)}
          onSelectRoomMode={(mode) => engineRef.current?.setRoomMode(mode)}
        />
      )}

      {phase === 'paused' && (
        <PauseModal
          hud={hud}
          onResume={() => engineRef.current?.resumeGame()}
          onRestart={() => engineRef.current?.restartGame()}
          onTitle={() => engineRef.current?.returnToTitle()}
          onSelectCharacter={(character) => engineRef.current?.setCharacter(character)}
          onOpenLegal={(tab) => setLegalTab(tab)}
        />
      )}

      {phase !== 'playing' && legalTab === null && (
        <CookieConsentBanner
          consent={consent}
          onAcceptAll={() => handleSaveConsent(true)}
          onEssentialOnly={() => handleSaveConsent(false)}
          onOpenLegal={(tab) => setLegalTab(tab)}
        />
      )}

      <LegalModal
        isOpen={legalTab !== null}
        initialTab={legalTab ?? 'privacy'}
        consent={consent}
        onClose={() => setLegalTab(null)}
        onSaveConsent={handleSaveConsent}
        onClearAllData={handleClearAllData}
      />
    </main>
  );
}
