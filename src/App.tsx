/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useRef, useState } from 'react';
import { GameHud } from './components/GameHud';
import { PauseModal } from './components/PauseModal';
import { TitleOverlay } from './components/TitleOverlay';
import { RuinsGameEngine } from './game/RuinsGameEngine';
import type { CharacterKind, GamePhase, HudSnapshot } from './game/types';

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

function getInitialRoom(): string {
  if (typeof window !== 'undefined') {
    const params = new URLSearchParams(window.location.search);
    const raw = params.get('room')?.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 16);
    if (raw) return raw;
  }
  return 'ruins';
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
  playerName: initialChar === 'girl' ? 'Maya' : 'Leo',
  roomCode: getInitialRoom(),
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
};

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<RuinsGameEngine | null>(null);
  const [phase, setPhase] = useState<GamePhase>(getInitialPhase);
  const [hud, setHud] = useState<HudSnapshot>(INITIAL_HUD);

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

    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  return (
    <main className="relative w-screen h-screen overflow-hidden bg-[#d5eaf6]">
      {/* Isolated WebGL mount container */}
      <div ref={mountRef} className="fixed inset-0 w-full h-full" />

      {phase === 'title' && (
        <TitleOverlay
          hud={hud}
          onSelectCharacter={(character, name) => engineRef.current?.setCharacter(character, name)}
          onJoinRoom={(roomCode, name) => engineRef.current?.setRoom(roomCode, name)}
          onStart={() => engineRef.current?.startGame()}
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
        />
      )}

      {phase === 'paused' && (
        <PauseModal
          hud={hud}
          onResume={() => engineRef.current?.resumeGame()}
          onRestart={() => engineRef.current?.restartGame()}
          onTitle={() => engineRef.current?.returnToTitle()}
          onSelectCharacter={(character) => engineRef.current?.setCharacter(character)}
          onJoinRoom={(roomCode) => engineRef.current?.setRoom(roomCode)}
        />
      )}
    </main>
  );
}
