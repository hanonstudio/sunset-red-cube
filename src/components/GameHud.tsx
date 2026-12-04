import React from 'react';
import type { HudSnapshot } from '../game/types';

interface GameHudProps {
  hud: HudSnapshot;
  onToggleMute: () => void;
  onPause: () => void;
  onInteract: () => void;
}

export const GameHud: React.FC<GameHudProps> = ({
  hud,
  onToggleMute,
  onPause,
  onInteract,
}) => {
  return (
    <div className="fixed inset-0 z-10 pointer-events-none flex flex-col justify-between p-4 md:p-6">
      {/* Top Perimeter Clusters */}
      <div className="flex items-start justify-between gap-4">
        {/* Top-left: World-matched Stone & Stack Status */}
        <div
          className="flex items-center gap-5 px-4 py-2.5 rounded-xl border-2 border-[#3a495e] bg-[#f7eedc]/95 shadow-[0_3px_0_rgba(44,58,78,0.82)] text-[#253244]"
        >
          <div className="flex items-center gap-2.5">
            <svg viewBox="0 0 24 24" className="w-6 h-6 shrink-0" aria-hidden="true">
              <rect x="3" y="3" width="18" height="18" rx="3" fill="#c94538" stroke="#2c3a4e" strokeWidth="2" />
              <rect x="6" y="6" width="12" height="12" rx="1.5" fill="none" stroke="#f4b595" strokeWidth="1.5" />
              <circle cx="12" cy="12" r="2.2" fill="#f4b595" />
            </svg>
            <div className="leading-tight">
              <div className="text-[11px] font-bold tracking-wider uppercase text-[#56677d]">
                Stones Found
              </div>
              <div className="text-xl font-bold tabular-nums text-[#253244]" data-testid="stones-found">
                {hud.stonesFound} / {hud.totalStones}
              </div>
            </div>
          </div>

          <div className="w-px h-8 bg-[#cbb899]" aria-hidden="true" />

          <div className="flex items-center gap-2.5">
            <svg viewBox="0 0 24 24" className="w-6 h-6 shrink-0" aria-hidden="true">
              <rect x="7" y="15" width="10" height="6" rx="1" fill="#c94538" stroke="#2c3a4e" strokeWidth="1.8" />
              <rect x="7" y="9" width="10" height="6" rx="1" fill="#d95344" stroke="#2c3a4e" strokeWidth="1.8" />
              <rect
                x="7"
                y="3"
                width="10"
                height="6"
                rx="1"
                fill={hud.tallestStack >= 3 ? '#e8b948' : '#e56655'}
                stroke="#2c3a4e"
                strokeWidth="1.8"
              />
            </svg>
            <div className="leading-tight">
              <div className="text-[11px] font-bold tracking-wider uppercase text-[#56677d]">
                Tallest Stack
              </div>
              <div className="text-xl font-bold tabular-nums text-[#253244]" data-testid="tallest-stack">
                {hud.tallestStack}
              </div>
            </div>
          </div>
        </div>

        {/* Top-right: Utility Square Icon Buttons */}
        <div className="flex items-center gap-2.5 pointer-events-auto">
          <button
            type="button"
            tabIndex={-1}
            aria-label={hud.muted ? 'Unmute Sound (M)' : 'Mute Sound (M)'}
            title={hud.muted ? 'Unmute Sound (M)' : 'Mute Sound (M)'}
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleMute();
            }}
            className="w-11 h-11 rounded-xl border-2 border-[#3a495e] bg-[#f7eedc]/95 hover:bg-[#efe1c6] shadow-[0_3px_0_rgba(44,58,78,0.82)] text-[#253244] flex items-center justify-center cursor-pointer transition-colors"
          >
            {hud.muted ? (
              <svg viewBox="0 0 24 24" className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M11 5L6 9H2v6h4l5 4V5z" fill="#c94538" fillOpacity="0.2" />
                <line x1="22" y1="9" x2="16" y2="15" />
                <line x1="16" y1="9" x2="22" y2="15" />
              </svg>
            ) : (
              <svg viewBox="0 0 24 24" className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M11 5L6 9H2v6h4l5 4V5z" fill="#7b9c3c" fillOpacity="0.25" />
                <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
                <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
              </svg>
            )}
          </button>

          <button
            type="button"
            tabIndex={-1}
            aria-label="Pause Game (P)"
            title="Pause Game (P)"
            onClick={(e) => {
              e.currentTarget.blur();
              onPause();
            }}
            className="w-11 h-11 rounded-xl border-2 border-[#3a495e] bg-[#f7eedc]/95 hover:bg-[#efe1c6] shadow-[0_3px_0_rgba(44,58,78,0.82)] text-[#253244] flex items-center justify-center cursor-pointer transition-colors"
          >
            <svg viewBox="0 0 24 24" className="w-5 h-5" fill="currentColor">
              <rect x="6" y="5" width="4" height="14" rx="1" />
              <rect x="14" y="5" width="4" height="14" rx="1" />
            </svg>
          </button>
        </div>
      </div>

      {/* Bottom Contextual Interaction Cue + Quiet Controls Strip */}
      <div className="flex flex-col items-center gap-2.5">
        {hud.interactHint.mode !== 'none' && (
          <div className="pointer-events-auto">
            <button
              type="button"
              tabIndex={-1}
              onClick={(e) => {
                e.currentTarget.blur();
                onInteract();
              }}
              data-testid="interact-prompt"
              className={`px-4 py-2 rounded-xl border-2 shadow-[0_3px_0_rgba(44,58,78,0.82)] flex items-center gap-3 cursor-pointer transition-colors ${
                hud.interactHint.mode === 'too_high' || hud.interactHint.mode === 'blocked'
                  ? 'border-[#8f382e] bg-[#fdf0eb]/95 text-[#6e241b]'
                  : 'border-[#3a495e] bg-[#f7eedc]/95 hover:bg-[#efe1c6] text-[#253244]'
              }`}
            >
              <span className="inline-flex items-center justify-center w-7 h-7 rounded-md bg-[#253244] text-[#fffaf2] text-xs font-bold">
                E
              </span>
              <div className="text-left leading-tight">
                <div className="text-sm font-bold">{hud.interactHint.label}</div>
                {hud.interactHint.sublabel && (
                  <div className="text-xs font-medium opacity-85">{hud.interactHint.sublabel}</div>
                )}
              </div>
            </button>
          </div>
        )}

        <p
          className="text-xs font-semibold text-[#253244] tracking-wide"
          style={{ textShadow: '0 1px 6px rgba(255, 250, 238, 0.92)' }}
        >
          {hud.carryingStone
            ? 'Carrying Red Stone · E Place / Stack · Space Jump · Arrows Move'
            : 'Arrows Move · Space Jump · E Pick Up Stone · Stand on a stone to stack 3 high'}
        </p>
      </div>
    </div>
  );
};
