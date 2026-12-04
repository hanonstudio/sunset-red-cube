import React from 'react';
import type { HudSnapshot } from '../game/types';

interface PauseModalProps {
  hud: HudSnapshot;
  onResume: () => void;
  onRestart: () => void;
  onTitle: () => void;
}

export const PauseModal: React.FC<PauseModalProps> = ({
  hud,
  onResume,
  onRestart,
  onTitle,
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
          Take your time — there are no timers here.
        </p>

        <div className="mt-5 grid grid-cols-2 gap-3">
          <div className="rounded-xl border border-[#cbb899] bg-[#efe3cb] p-3 text-center">
            <div className="text-[11px] font-bold uppercase tracking-wider text-[#56677d]">
              Stones Found
            </div>
            <div className="mt-0.5 text-2xl font-bold tabular-nums">
              {hud.stonesFound} / {hud.totalStones}
            </div>
          </div>
          <div className="rounded-xl border border-[#cbb899] bg-[#efe3cb] p-3 text-center">
            <div className="text-[11px] font-bold uppercase tracking-wider text-[#56677d]">
              Tallest Stack
            </div>
            <div className="mt-0.5 text-2xl font-bold tabular-nums">{hud.tallestStack}</div>
          </div>
        </div>

        <div className="mt-6 flex flex-col gap-2.5">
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
            Reset Stones
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.currentTarget.blur();
              onTitle();
            }}
            className="w-full py-2.5 rounded-xl bg-transparent hover:bg-[#ebe0ca] text-[#45566c] font-semibold text-sm cursor-pointer transition-colors"
          >
            Title Screen
          </button>
        </div>
      </div>
    </div>
  );
};
