import React from 'react';
import type { CharacterKind, HudSnapshot } from '../game/types';
import type { LegalTab } from './LegalModal';

interface PauseModalProps {
  hud: HudSnapshot;
  onResume: () => void;
  onRestart: () => void;
  onTitle: () => void;
  onSelectCharacter: (character: CharacterKind) => void;
  onOpenLegal: (tab: LegalTab) => void;
}

export const PauseModal: React.FC<PauseModalProps> = ({
  hud,
  onResume,
  onRestart,
  onTitle,
  onSelectCharacter,
  onOpenLegal,
}) => {
  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center bg-[#253244]/45 p-6">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="pause-title"
        className="w-full max-w-sm rounded-2xl border-2 border-[#3a495e] bg-[#f7eedc] p-7 shadow-[0_8px_0_rgba(37,50,68,0.85)] text-[#253244]"
      >
        <h2 id="pause-title" className="font-display text-3xl font-bold text-center">
          Resting by the Ruins
        </h2>
        <p className="mt-1.5 text-sm text-center text-[#52647a]">
          {hud.roomMode === 'multiplayer'
            ? `Room ${hud.roomCode} · Score ${hud.localScore} - ${hud.opponentScore}`
            : `vs. AI Bot · Score ${hud.localScore} - ${hud.opponentScore}`}
        </p>

        <div className="mt-5 grid grid-cols-2 gap-3">
          <div className="rounded-xl border border-[#cbb899] bg-[#efe3cb] p-3 text-center">
            <div className="text-[11px] font-bold uppercase tracking-wider text-[#56677d]">
              Your HP
            </div>
            <div className="mt-0.5 text-2xl font-bold tabular-nums text-[#b8372b]">
              {hud.hp} / {hud.maxHp}
            </div>
          </div>
          <div className="rounded-xl border border-[#cbb899] bg-[#efe3cb] p-3 text-center">
            <div className="text-[11px] font-bold uppercase tracking-wider text-[#56677d]">
              {hud.opponentName ?? 'Stones'}
            </div>
            <div className="mt-0.5 text-2xl font-bold tabular-nums">
              {hud.opponentHp !== null ? `${hud.opponentHp} / ${hud.maxHp}` : `${hud.stonesFound}/${hud.totalStones}`}
            </div>
          </div>
        </div>

        {/* Character Switch inside Pause */}
        <div className="mt-4 grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={(e) => {
              e.currentTarget.blur();
              onSelectCharacter('boy');
            }}
            className={`py-2 rounded-lg text-xs font-bold border-2 cursor-pointer transition-colors ${
              hud.character === 'boy'
                ? 'border-[#34231f] bg-[#e6b844] text-[#1f2b3d]'
                : 'border-[#cbb899] bg-[#efe3cb] text-[#52647a] hover:bg-[#e7d6b5]'
            }`}
          >
            Duck Cap Boy
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.currentTarget.blur();
              onSelectCharacter('girl');
            }}
            className={`py-2 rounded-lg text-xs font-bold border-2 cursor-pointer transition-colors ${
              hud.character === 'girl'
                ? 'border-[#34231f] bg-[#f6cf3e] text-[#1f2b3d]'
                : 'border-[#cbb899] bg-[#efe3cb] text-[#52647a] hover:bg-[#e7d6b5]'
            }`}
          >
            Bucket Hat Girl
          </button>
        </div>

        <div className="mt-5 flex flex-col gap-2.5">
          <button
            type="button"
            data-start="true"
            onClick={(e) => {
              e.currentTarget.blur();
              onResume();
            }}
            className="w-full py-3 rounded-xl bg-[#c94538] hover:bg-[#b5392d] text-[#fffaf2] font-semibold text-base border-2 border-[#34231f] shadow-[0_3px_0_#34231f] cursor-pointer transition-colors"
          >
            Resume
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.currentTarget.blur();
              onRestart();
            }}
            className="w-full py-2.5 rounded-xl bg-[#e6d5b5] hover:bg-[#dcc69e] text-[#253244] font-semibold text-sm border-2 border-[#3a495e] cursor-pointer transition-colors"
          >
            Reset Round
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.currentTarget.blur();
              onTitle();
            }}
            className="w-full py-2.5 rounded-xl bg-transparent hover:bg-[#ebe0ca] text-[#45566c] font-semibold text-sm cursor-pointer transition-colors"
          >
            Start Menu
          </button>
        </div>

        <nav
          aria-label="Legal and privacy preferences"
          className="mt-4 pt-3 border-t border-[#cbb899] flex flex-wrap items-center justify-center gap-2 text-[11px] font-semibold text-[#52647a]"
        >
          <button
            type="button"
            onClick={() => onOpenLegal('privacy')}
            className="underline hover:text-[#1f2b3d] cursor-pointer py-1"
          >
            Privacy
          </button>
          <span aria-hidden="true">·</span>
          <button
            type="button"
            onClick={() => onOpenLegal('cookies')}
            className="underline hover:text-[#1f2b3d] cursor-pointer py-1"
          >
            Cookies &amp; Storage
          </button>
          <span aria-hidden="true">·</span>
          <button
            type="button"
            onClick={() => onOpenLegal('terms')}
            className="underline hover:text-[#1f2b3d] cursor-pointer py-1"
          >
            Terms
          </button>
          <span aria-hidden="true">·</span>
          <button
            type="button"
            onClick={() => onOpenLegal('imprint')}
            className="underline hover:text-[#1f2b3d] cursor-pointer py-1"
          >
            Legal Notice
          </button>
        </nav>
      </div>
    </div>
  );
};
