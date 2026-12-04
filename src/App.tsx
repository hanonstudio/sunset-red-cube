/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useRef, useState } from 'react';
import { GameHud } from './components/GameHud';
import { PauseModal } from './components/PauseModal';
import { TitleOverlay } from './components/TitleOverlay';
import { RuinsGameEngine } from './game/RuinsGameEngine';
import type { GamePhase, HudSnapshot } from './game/types';

function getInitialPhase(): GamePhase {
  if (typeof window !== 'undefined') {
    const params = new URLSearchParams(window.location.search);
    if (params.get('autostart') === '1') return 'playing';
  }
  return 'title';
}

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
        <TitleOverlay onStart={() => engineRef.current?.startGame()} />
      )}

      {phase === 'playing' && (
        <GameHud
          hud={hud}
          onToggleMute={() => engineRef.current?.toggleMute()}
          onPause={() => engineRef.current?.pauseGame()}
          onInteract={() => engineRef.current?.triggerInteractAction()}
        />
      )}

      {phase === 'paused' && (
        <PauseModal
          hud={hud}
          onResume={() => engineRef.current?.resumeGame()}
          onRestart={() => engineRef.current?.restartGame()}
          onTitle={() => engineRef.current?.returnToTitle()}
        />
      )}
    </main>
  );
}
