import React, { useState } from 'react';
import { LOBSTER_SPAWN_DELAY } from '../game/rules';
import type { CharacterKind, HudSnapshot, RoomMode } from '../game/types';

interface GameHudProps {
  hud: HudSnapshot;
  onToggleMute: () => void;
  onPause: () => void;
  onInteract: () => void;
  onThrowDuck: () => void;
  onSwitchCharacter: (character: CharacterKind) => void;
  onSelectRoomMode: (mode: RoomMode) => void;
}

export const GameHud: React.FC<GameHudProps> = ({
  hud,
  onToggleMute,
  onPause,
  onInteract,
  onThrowDuck,
  onSwitchCharacter,
  onSelectRoomMode,
}) => {
  const [copiedInvite, setCopiedInvite] = useState(false);

  const handleCopyInvite = async () => {
    const url = new URL(window.location.href);
    url.searchParams.set('peer', hud.roomCode);
    try {
      await navigator.clipboard.writeText(url.toString());
      setCopiedInvite(true);
      window.setTimeout(() => setCopiedInvite(false), 1600);
    } catch {
      // Clipboard blocked in restricted iframe
    }
  };

  const waitingForPlayer = hud.roomMode === 'multiplayer' && hud.remotePlayers.length === 0;

  const totalHeldDucks = hud.leftHandDucks + hud.rightHandDucks;
  const bothHandsFree = totalHeldDucks === 0 && !hud.carryingStone;

  return (
    <div className="fixed inset-0 z-10 pointer-events-none flex flex-col justify-between p-3 sm:p-4 md:p-6">
      {/* Top Perimeter Clusters */}
      <div className="flex flex-col-reverse md:flex-row md:items-start md:justify-between gap-2 md:gap-4 w-full max-w-full">
        {/* Top-left: Health Points, Left/Right Hand Ducks, Stones & Room Presence */}
        <div className="flex flex-wrap items-center gap-2 sm:gap-3 min-w-0 max-w-full">
          {/* Life Points & Opponent Bar */}
          <div className="flex items-center gap-2.5 sm:gap-4 px-2.5 sm:px-4 py-2 sm:py-2.5 rounded-xl border-2 border-[#3a495e] bg-[#f7eedc]/95 shadow-[0_3px_0_rgba(44,58,78,0.82)] text-[#253244] max-w-full">
            <div className="min-w-[78px] sm:min-w-[104px]">
              <div className="flex items-center justify-between gap-1.5 text-[10px] sm:text-[11px] font-bold tracking-wider uppercase text-[#56677d]">
                <span>{hud.playerName}</span>
                <span className="tabular-nums text-[#b8372b]" data-testid="player-hp">
                  {hud.hp}/{hud.maxHp} HP
                </span>
              </div>
              <div className="mt-1 h-2 sm:h-2.5 w-full rounded-sm bg-[#e4d5bc] border border-[#3a495e] overflow-hidden">
                <div
                  className="h-full bg-[#d24739] transition-all duration-200"
                  style={{ width: `${Math.max(0, Math.min(100, (hud.hp / hud.maxHp) * 100))}%` }}
                />
              </div>
            </div>

            {hud.opponentHp !== null && hud.opponentName && (
              <>
                <div className="w-px h-7 sm:h-8 bg-[#cbb899]" aria-hidden="true" />
                <div className="min-w-[78px] sm:min-w-[104px]">
                  <div className="flex items-center justify-between gap-1.5 text-[10px] sm:text-[11px] font-bold tracking-wider uppercase text-[#56677d]">
                    <span className="truncate max-w-[64px] sm:max-w-[78px]">{hud.opponentName}</span>
                    <span className="tabular-nums text-[#253244]" data-testid="opponent-hp">
                      {hud.opponentHp}/{hud.maxHp}
                    </span>
                  </div>
                  <div className="mt-1 h-2 sm:h-2.5 w-full rounded-sm bg-[#e4d5bc] border border-[#3a495e] overflow-hidden">
                    <div
                      className="h-full bg-[#e3862f] transition-all duration-200"
                      style={{ width: `${Math.max(0, Math.min(100, (hud.opponentHp / hud.maxHp) * 100))}%` }}
                    />
                  </div>
                </div>
                <div className="w-px h-7 sm:h-8 bg-[#cbb899]" aria-hidden="true" />
                <div className="text-center leading-tight shrink-0">
                  <div className="text-[9px] sm:text-[10px] font-bold tracking-wider uppercase text-[#56677d]">
                    Team Wins
                  </div>
                  <div className="text-xs sm:text-sm font-bold tabular-nums text-[#253244]" data-testid="match-score">
                    {hud.localScore} - {hud.opponentScore}
                  </div>
                </div>
              </>
            )}
          </div>

          {/* Left / Right Hand Duck Capacity + Red Cube Shield Status */}
          <div className="flex items-center gap-2.5 sm:gap-3.5 px-2.5 sm:px-3.5 py-1.5 sm:py-2 rounded-xl border-2 border-[#3a495e] bg-[#f7eedc]/95 shadow-[0_3px_0_rgba(44,58,78,0.82)] text-[#253244]">
            <div className="flex items-center gap-1.5 sm:gap-2">
              <svg viewBox="0 0 24 24" className="w-5 h-5 sm:w-6 sm:h-6 shrink-0" aria-hidden="true">
                <ellipse cx="12" cy="14.5" rx="7.5" ry="5.5" fill="#f7cf34" stroke="#2c3a4e" strokeWidth="1.8" />
                <circle cx="14.5" cy="8.5" r="4" fill="#f7cf34" stroke="#2c3a4e" strokeWidth="1.8" />
                <ellipse cx="18.8" cy="9" rx="2.3" ry="1.2" fill="#ec7324" stroke="#2c3a4e" strokeWidth="1.4" />
                <circle cx="15.5" cy="8" r="1" fill="#fffef8" />
              </svg>
              <div className="leading-tight">
                <div className="text-[9px] sm:text-[10px] font-bold tracking-wider uppercase text-[#56677d]">
                  Ducks (L / R)
                </div>
                <div className="text-xs sm:text-sm font-bold tabular-nums text-[#253244]" data-testid="ducks-held">
                  {hud.leftHandDucks}/2 · {hud.rightHandDucks}/2
                </div>
              </div>
            </div>

            <div className="w-px h-6 sm:h-7 bg-[#cbb899]" aria-hidden="true" />

            <div className="flex items-center gap-1.5 sm:gap-2">
              <svg viewBox="0 0 24 24" className="w-4 h-4 sm:w-5 sm:h-5 shrink-0" aria-hidden="true">
                <rect x="3" y="3" width="18" height="18" rx="3" fill="#c94538" stroke="#2c3a4e" strokeWidth="2" />
                <rect x="6" y="6" width="12" height="12" rx="1.5" fill="none" stroke="#f4b595" strokeWidth="1.5" />
              </svg>
              <div className="leading-tight">
                <div className="text-[9px] sm:text-[10px] font-bold tracking-wider uppercase text-[#56677d]">
                  {hud.carryingStone ? 'Shielding' : bothHandsFree ? 'Hands Free' : 'Hands Busy'}
                </div>
                <div className="text-xs sm:text-sm font-bold tabular-nums text-[#253244]" data-testid="stones-found">
                  {hud.stonesFound}/{hud.totalStones}
                </div>
              </div>
            </div>
          </div>

          {/* Compact Mode / Room & Character Switcher */}
          <div className="pointer-events-auto flex items-center gap-2 px-2.5 sm:px-3.5 py-1.5 sm:py-2 rounded-xl border-2 border-[#3a495e] bg-[#f7eedc]/95 shadow-[0_3px_0_rgba(44,58,78,0.82)] text-[#253244]">
            <button
              type="button"
              tabIndex={-1}
              onClick={(e) => {
                e.currentTarget.blur();
                if (hud.roomMode === 'multiplayer') handleCopyInvite();
              }}
              title={hud.roomMode === 'multiplayer' ? 'Copy room invite link' : 'Co-op Team with AI'}
              className="text-left leading-tight cursor-pointer hover:opacity-80"
            >
              <div className="text-[9px] sm:text-[10px] font-bold tracking-wider uppercase text-[#56677d]">
                {hud.roomMode === 'multiplayer'
                  ? copiedInvite
                    ? 'Link Copied'
                    : `Room ${hud.roomCode}`
                  : 'Co-op Team'}
              </div>
              <div className="text-xs sm:text-sm font-bold tabular-nums" data-testid="player-count">
                {hud.roomMode === 'multiplayer'
                  ? `${hud.playerCount} Players`
                  : 'with AI'}
              </div>
            </button>

            <div className="w-px h-6 sm:h-7 bg-[#cbb899]" aria-hidden="true" />

            <button
              type="button"
              tabIndex={-1}
              data-testid="hud-switch-character"
              onClick={(e) => {
                e.currentTarget.blur();
                onSwitchCharacter(hud.character === 'boy' ? 'girl' : 'boy');
              }}
              title="Switch between Boy and Girl"
              className="px-2 sm:px-2.5 py-1 sm:py-1.5 rounded-lg border border-[#3a495e] bg-[#efe3cb] hover:bg-[#e5d2ad] text-xs font-bold cursor-pointer transition-colors"
            >
              {hud.character === 'boy' ? 'Boy' : 'Girl'}
            </button>
          </div>
        </div>

        {/* Top-right: Monster Corner Status + Utility Square Icon Buttons */}
        <div className="flex items-start justify-end gap-2 sm:gap-2.5 shrink-0 self-end md:self-auto max-w-full">
          {hud.lobsterHp !== null && (
            <div
              data-testid="lobster-boss-hud"
              className="px-3 sm:px-3.5 py-1.5 sm:py-2 rounded-xl border-2 border-[#6e1c16] bg-[#fff1e6]/95 shadow-[0_3px_0_rgba(74,18,14,0.85)] text-[#2b1715] min-w-[150px] sm:min-w-[205px]"
            >
              <div className="flex items-center justify-between gap-2 text-[10px] sm:text-[11px] font-bold tracking-wider uppercase">
                <span className="text-[#9e2318] whitespace-nowrap">
                  {hud.lobsterPhase === 'submerged'
                    ? 'Lobster Soon'
                    : hud.lobsterPhase === 'defeated'
                      ? 'Lobster KO'
                      : hud.lobsterHp <= 10
                        ? 'Lobster · Fast!'
                        : 'Evil Lobster'}
                </span>
                <span className="tabular-nums text-[#6e1c16] whitespace-nowrap" data-testid="lobster-hp">
                  {hud.lobsterPhase === 'submerged' && hud.lobsterSpawnSeconds !== null
                    ? `${Math.floor(hud.lobsterSpawnSeconds / 60)}:${String(hud.lobsterSpawnSeconds % 60).padStart(2, '0')}`
                    : `${hud.lobsterHp}/${hud.lobsterMaxHp} HP`}
                </span>
              </div>
              <div className="mt-1 h-2 w-full rounded-sm bg-[#f2d4cb] border border-[#6e1c16] overflow-hidden">
                {hud.lobsterPhase === 'submerged' && hud.lobsterSpawnSeconds !== null ? (
                  <div
                    className="h-full bg-[#3ea674] transition-all duration-300"
                    style={{
                      width: `${Math.max(0, Math.min(100, ((LOBSTER_SPAWN_DELAY - hud.lobsterSpawnSeconds) / LOBSTER_SPAWN_DELAY) * 100))}%`,
                    }}
                  />
                ) : (
                  <div
                    className={`h-full transition-all duration-200 ${
                      hud.lobsterHp <= 10 ? 'bg-[#ff4b2b]' : 'bg-[#d63628]'
                    }`}
                    style={{
                      width: `${Math.max(0, Math.min(100, (hud.lobsterHp / hud.lobsterMaxHp) * 100))}%`,
                    }}
                  />
                )}
              </div>
            </div>
          )}

          <div className="flex items-center gap-1.5 sm:gap-2 pointer-events-auto">
            <button
              type="button"
              tabIndex={-1}
              aria-label={hud.muted ? 'Unmute Sound (M)' : 'Mute Sound (M)'}
              title={hud.muted ? 'Unmute Sound (M)' : 'Mute Sound (M)'}
              onClick={(e) => {
                e.currentTarget.blur();
                onToggleMute();
              }}
              className="w-10 h-10 sm:w-11 sm:h-11 rounded-xl border-2 border-[#3a495e] bg-[#f7eedc]/95 hover:bg-[#efe1c6] shadow-[0_3px_0_rgba(44,58,78,0.82)] text-[#253244] flex items-center justify-center cursor-pointer transition-colors"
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
              className="w-10 h-10 sm:w-11 sm:h-11 rounded-xl border-2 border-[#3a495e] bg-[#f7eedc]/95 hover:bg-[#efe1c6] shadow-[0_3px_0_rgba(44,58,78,0.82)] text-[#253244] flex items-center justify-center cursor-pointer transition-colors"
            >
              <svg viewBox="0 0 24 24" className="w-5 h-5" fill="currentColor">
                <rect x="6" y="5" width="4" height="14" rx="1" />
                <rect x="14" y="5" width="4" height="14" rx="1" />
              </svg>
            </button>
          </div>
        </div>
      </div>

      {/* Clear Center Viewport — Only Level Complete or Waiting Banner */}
      <div className="flex flex-col items-center gap-2">
        {hud.winnerName ? (
          <div className="self-center px-6 py-3 rounded-2xl border-2 border-[#34231f] bg-[#ffe88c] shadow-[0_5px_0_#34231f] text-center text-[#1f2b3d]">
            <div className="text-xs font-bold uppercase tracking-wider text-[#8f4c12]">
              {hud.winnerName === 'Team Victory' ? 'Level Complete' : 'Round Over'}
            </div>
            <div className="font-display text-2xl font-bold">
              {hud.winnerName === 'Team Victory' ? 'Team Victory!' : `${hud.winnerName} Wins!`}
            </div>
          </div>
        ) : waitingForPlayer ? (
          <div
            data-testid="waiting-for-player-banner"
            className="pointer-events-auto self-center px-4 py-2 rounded-xl border-2 border-[#3a495e] bg-[#f7eedc]/95 shadow-[0_3px_0_rgba(44,58,78,0.82)] text-[#253244] flex flex-wrap items-center justify-center gap-3"
          >
            <span className="text-xs font-bold">
              Waiting for teammate in room &ldquo;{hud.roomCode}&rdquo;
            </span>
            <button
              type="button"
              tabIndex={-1}
              onClick={(e) => {
                e.currentTarget.blur();
                handleCopyInvite();
              }}
              className="px-2.5 py-1 rounded-lg border border-[#3a495e] bg-[#efe3cb] hover:bg-[#e4d2ae] text-xs font-bold cursor-pointer"
            >
              {copiedInvite ? 'Link Copied' : 'Copy Invite'}
            </button>
            <button
              type="button"
              tabIndex={-1}
              onClick={(e) => {
                e.currentTarget.blur();
                onSelectRoomMode('ai');
              }}
              className="px-2.5 py-1 rounded-lg border border-[#34231f] bg-[#f7cf34] hover:bg-[#eec11d] text-xs font-bold cursor-pointer"
            >
              Add AI Instead
            </button>
          </div>
        ) : null}
      </div>

      {/* Bottom Contextual Interaction Cue + Throw Duck Action + Quiet Controls Strip */}
      <div className="flex flex-col items-center gap-2.5">
        <div className="flex flex-wrap items-center justify-center gap-2.5">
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
                  hud.interactHint.mode === 'too_high' ||
                  hud.interactHint.mode === 'blocked' ||
                  hud.interactHint.mode === 'hands_full'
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

          {totalHeldDucks > 0 && !hud.carryingStone && (
            <div className="pointer-events-auto">
              <button
                type="button"
                tabIndex={-1}
                data-testid="throw-duck-btn"
                onClick={(e) => {
                  e.currentTarget.blur();
                  onThrowDuck();
                }}
                className="px-4 py-2 rounded-xl border-2 border-[#34231f] bg-[#f7cf34] hover:bg-[#eec11d] shadow-[0_3px_0_#34231f] text-[#1f2b3d] flex items-center gap-2.5 cursor-pointer transition-colors"
              >
                <span
                  aria-hidden="true"
                  className="inline-flex items-center justify-center w-7 h-7 rounded-md bg-[#34231f] text-[#fffaf2]"
                >
                  <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <rect x="6" y="3" width="12" height="18" rx="6" />
                    <path d="M6 10h12" />
                    <path d="M12 3v7" />
                    <path d="M8 6.5a3.5 3.5 0 0 1 3.5-3" />
                  </svg>
                </span>
                <div className="text-left leading-tight">
                  <div className="text-sm font-bold">Throw Duck ({totalHeldDucks})</div>
                  <div className="text-xs font-medium opacity-85">Left Click to throw</div>
                </div>
              </button>
            </div>
          )}
        </div>

        <p
          className="text-xs font-semibold text-[#253244] tracking-wide text-center"
          style={{ textShadow: '0 1px 6px rgba(255, 250, 238, 0.92)' }}
        >
          {hud.carryingStone
            ? 'Holding Red Block (Shields Ducks) · E / Right-Click Place · Space Jump · ESC Pause'
            : totalHeldDucks > 0
              ? 'Left-Click Throw Duck · E / Right-Click Grab More (2/hand) · ESC Pause'
              : 'Mouse Aim · WASD Move · E / Right-Click Grab Ducks or Red Blocks · ESC Pause'}
        </p>
      </div>
    </div>
  );
};

