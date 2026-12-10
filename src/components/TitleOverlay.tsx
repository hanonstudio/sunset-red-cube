import React, { useState } from 'react';
import type { CharacterKind, HudSnapshot, RoomMode } from '../game/types';
import type { LegalTab } from './LegalModal';

interface TitleOverlayProps {
  hud: HudSnapshot;
  onSelectCharacter: (character: CharacterKind, name?: string) => void;
  onSelectRoomMode: (mode: RoomMode) => void;
  onJoinRoom: (roomCode: string, name?: string, mode?: RoomMode) => void;
  onStart: () => void;
  onOpenLegal: (tab: LegalTab) => void;
}

export const TitleOverlay: React.FC<TitleOverlayProps> = ({
  hud,
  onSelectCharacter,
  onSelectRoomMode,
  onJoinRoom,
  onStart,
  onOpenLegal,
}) => {
  const [nameInput, setNameInput] = useState(hud.playerName);
  const [roomInput, setRoomInput] = useState(hud.roomCode);
  const [copiedInvite, setCopiedInvite] = useState(false);

  const handleChooseCharacter = (char: CharacterKind) => {
    const trimmed = nameInput.trim();
    const nextName =
      !trimmed || trimmed === 'Leo' || trimmed === 'Maya'
        ? char === 'girl'
          ? 'Maya'
          : 'Leo'
        : trimmed;
    setNameInput(nextName);
    onSelectCharacter(char, nextName);
  };

  const handleStart = () => {
    const cleanRoom = roomInput.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 16) || 'ruins';
    const cleanName = nameInput.trim().slice(0, 16) || (hud.character === 'girl' ? 'Maya' : 'Leo');
    if (cleanRoom !== hud.roomCode || cleanName !== hud.playerName) {
      onJoinRoom(cleanRoom, cleanName, hud.roomMode);
    }
    onStart();
  };

  const handleCopyInvite = async () => {
    const cleanRoom = roomInput.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 16) || 'ruins';
    const url = new URL(window.location.href);
    url.searchParams.set('room', cleanRoom);
    url.searchParams.set('mode', hud.roomMode);
    try {
      await navigator.clipboard.writeText(url.toString());
      setCopiedInvite(true);
      window.setTimeout(() => setCopiedInvite(false), 1800);
    } catch {
      // Clipboard blocked in restricted iframe
    }
  };

  return (
    <div className="fixed inset-0 z-20 flex flex-col justify-between p-6 md:p-12 pointer-events-none">
      {/* Upper-left negative space lockup over sunlit sky & arches */}
      <div
        className="max-w-md pointer-events-auto rounded-2xl px-5 py-4 -mx-2 -my-2"
        style={{
          background:
            'radial-gradient(ellipse at 42% 48%, rgba(252, 247, 234, 0.86) 0%, rgba(252, 247, 234, 0.62) 64%, rgba(252, 247, 234, 0) 100%)',
        }}
      >
        <div className="mb-2.5">
          <svg
            viewBox="0 0 180 64"
            className="w-40 h-14 drop-shadow-[0_2px_10px_rgba(32,44,64,0.28)]"
            aria-hidden="true"
          >
            <path
              d="M16 58 V28 A26 26 0 0 1 68 28 V58 H55 V29 A13 13 0 0 0 29 29 V58 Z"
              fill="#efe0c2"
              stroke="#3a495e"
              strokeWidth="2.5"
              strokeLinejoin="round"
            />
            <rect x="86" y="42" width="16" height="16" rx="2" fill="#c94538" stroke="#3a495e" strokeWidth="2.2" />
            <rect x="86" y="25" width="16" height="16" rx="2" fill="#d95344" stroke="#3a495e" strokeWidth="2.2" />
            <rect x="86" y="8" width="16" height="16" rx="2" fill="#e56655" stroke="#3a495e" strokeWidth="2.2" />
            <rect x="108" y="42" width="16" height="16" rx="2" fill="#c94538" stroke="#3a495e" strokeWidth="2.2" />
            <circle cx="144" cy="22" r="10" fill="#f2cf72" stroke="#3a495e" strokeWidth="2" />
            <path d="M24 18 Q36 22 44 14" fill="none" stroke="#7b9c3c" strokeWidth="3" strokeLinecap="round" />
          </svg>
        </div>

        <h1
          className="font-display text-4xl md:text-5xl font-bold tracking-tight text-[#1f2b3d] leading-[1.06]"
          style={{ textShadow: '0 2px 16px rgba(255, 250, 238, 0.96)' }}
        >
          Sunlit Ruins
        </h1>
        <p
          className="mt-2 text-sm md:text-base font-medium text-[#243449] leading-snug"
          style={{ textShadow: '0 1px 12px rgba(255, 250, 238, 0.96)' }}
        >
          Grab pond ducks, throw them like grenades, block with red stones, and hide behind ruins.
        </p>

        {/* Character Selector: Explorer Boy vs Puffer Girl */}
        <div className="mt-4 grid grid-cols-2 gap-2.5">
          <button
            type="button"
            data-testid="select-boy"
            onClick={(e) => {
              e.currentTarget.blur();
              handleChooseCharacter('boy');
            }}
            className={`px-3 py-2.5 rounded-xl border-2 text-left transition-transform cursor-pointer flex items-center gap-2.5 ${
              hud.character === 'boy'
                ? 'border-[#34231f] bg-[#f7eedc] shadow-[0_3px_0_#34231f] text-[#1f2b3d]'
                : 'border-[#56677d]/60 bg-[#f7eedc]/75 hover:bg-[#f7eedc] text-[#3a495e]'
            }`}
          >
            <svg viewBox="0 0 32 32" className="w-8 h-8 shrink-0" aria-hidden="true">
              <circle cx="16" cy="18" r="10" fill="#e4b292" stroke="#34231f" strokeWidth="2" />
              <path d="M6 15 C6 8 26 8 26 15 Z" fill="#e6b844" stroke="#34231f" strokeWidth="2" />
              <ellipse cx="16" cy="15" rx="7" ry="2.6" fill="#e2702c" stroke="#34231f" strokeWidth="1.6" />
              <circle cx="12.5" cy="19" r="2" fill="#fffef9" stroke="#34231f" strokeWidth="1.4" />
              <circle cx="19.5" cy="19" r="2" fill="#fffef9" stroke="#34231f" strokeWidth="1.4" />
            </svg>
            <div className="min-w-0 leading-tight">
              <div className="text-xs font-bold uppercase tracking-wider text-[#56677d]">Explorer</div>
              <div className="text-sm font-bold truncate">Duck Cap Boy</div>
            </div>
          </button>

          <button
            type="button"
            data-testid="select-girl"
            onClick={(e) => {
              e.currentTarget.blur();
              handleChooseCharacter('girl');
            }}
            className={`px-3 py-2.5 rounded-xl border-2 text-left transition-transform cursor-pointer flex items-center gap-2.5 ${
              hud.character === 'girl'
                ? 'border-[#34231f] bg-[#fff5e2] shadow-[0_3px_0_#34231f] text-[#1f2b3d]'
                : 'border-[#56677d]/60 bg-[#f7eedc]/75 hover:bg-[#f7eedc] text-[#3a495e]'
            }`}
          >
            <svg viewBox="0 0 32 32" className="w-8 h-8 shrink-0" aria-hidden="true">
              <path d="M6 17 C6 24 8 28 11 28 L21 28 C24 28 26 24 26 17 Z" fill="#7a4e30" />
              <circle cx="16" cy="18" r="9.5" fill="#f1c2a0" stroke="#34231f" strokeWidth="2" />
              <path d="M5 14 L27 14 L24 7 L8 7 Z" fill="#f38f3c" stroke="#34231f" strokeWidth="2" strokeLinejoin="round" />
              <path d="M3 15 Q16 12 29 15" fill="none" stroke="#f38f3c" strokeWidth="3.5" strokeLinecap="round" />
              <circle cx="12.5" cy="19" r="2" fill="#fffef9" stroke="#34231f" strokeWidth="1.4" />
              <circle cx="19.5" cy="19" r="2" fill="#fffef9" stroke="#34231f" strokeWidth="1.4" />
            </svg>
            <div className="min-w-0 leading-tight">
              <div className="text-xs font-bold uppercase tracking-wider text-[#b65a1c]">Adventurer</div>
              <div className="text-sm font-bold truncate">Bucket Hat Girl</div>
            </div>
          </button>
        </div>

        {/* Opponent Mode Selector: AI Opponent vs Wait for Human Player */}
        <div className="mt-3 grid grid-cols-2 gap-2.5" role="group" aria-label="Match mode">
          <button
            type="button"
            data-testid="mode-ai"
            onClick={(e) => {
              e.currentTarget.blur();
              onSelectRoomMode('ai');
            }}
            className={`px-3 py-2 rounded-xl border-2 text-left transition-colors cursor-pointer ${
              hud.roomMode === 'ai'
                ? 'border-[#34231f] bg-[#f7cf34] shadow-[0_3px_0_#34231f] text-[#1f2b3d]'
                : 'border-[#56677d]/60 bg-[#f7eedc]/75 hover:bg-[#f7eedc] text-[#3a495e]'
            }`}
          >
            <div className="text-[11px] font-bold uppercase tracking-wider opacity-80">Solo Match</div>
            <div className="text-xs font-bold truncate">Play vs AI Player</div>
          </button>

          <button
            type="button"
            data-testid="mode-multiplayer"
            onClick={(e) => {
              e.currentTarget.blur();
              onSelectRoomMode('multiplayer');
            }}
            className={`px-3 py-2 rounded-xl border-2 text-left transition-colors cursor-pointer ${
              hud.roomMode === 'multiplayer'
                ? 'border-[#34231f] bg-[#f7cf34] shadow-[0_3px_0_#34231f] text-[#1f2b3d]'
                : 'border-[#56677d]/60 bg-[#f7eedc]/75 hover:bg-[#f7eedc] text-[#3a495e]'
            }`}
          >
            <div className="text-[11px] font-bold uppercase tracking-wider opacity-80">Online Room</div>
            <div className="text-xs font-bold truncate">Wait for Player 2</div>
          </button>
        </div>

        {/* Name & Shared Room Row */}
        <div className="mt-3 grid grid-cols-2 gap-2.5">
          <label className="block">
            <span className="block text-[11px] font-bold uppercase tracking-wider text-[#425368] mb-1">
              Nickname (No Real Name)
            </span>
            <input
              type="text"
              value={nameInput}
              maxLength={16}
              onChange={(e) => setNameInput(e.target.value)}
              onBlur={() => {
                const cleanName = nameInput.trim().slice(0, 16) || (hud.character === 'girl' ? 'Maya' : 'Leo');
                setNameInput(cleanName);
                onSelectCharacter(hud.character, cleanName);
              }}
              className="w-full px-3 py-2 rounded-lg border-2 border-[#3a495e] bg-[#fffaf0] text-sm font-semibold text-[#1f2b3d] focus:outline-none focus:border-[#c94538]"
              placeholder="Fun nickname"
            />
          </label>

          <label className="block">
            <span className="block text-[11px] font-bold uppercase tracking-wider text-[#425368] mb-1">
              {hud.roomMode === 'multiplayer' && hud.playerCount <= 1
                ? 'Room (Waiting for P2)'
                : `Room (${hud.playerCount} in courtyard)`}
            </span>
            <input
              type="text"
              value={roomInput}
              maxLength={16}
              onChange={(e) => setRoomInput(e.target.value)}
              onBlur={() => {
                const cleanRoom = roomInput.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 16) || 'ruins';
                setRoomInput(cleanRoom);
                if (cleanRoom !== hud.roomCode) {
                  onJoinRoom(cleanRoom, nameInput, hud.roomMode);
                }
              }}
              className="w-full px-3 py-2 rounded-lg border-2 border-[#3a495e] bg-[#fffaf0] text-sm font-semibold text-[#1f2b3d] focus:outline-none focus:border-[#c94538]"
              placeholder="ruins"
            />
          </label>
        </div>

        <div className="mt-5 flex flex-wrap items-center gap-3">
          <button
            type="button"
            data-start="true"
            onClick={(e) => {
              e.currentTarget.blur();
              handleStart();
            }}
            className="px-7 py-3 rounded-lg bg-[#c94538] hover:bg-[#b5392d] active:translate-y-0.5 text-[#fffaf2] font-semibold text-base tracking-wide border-2 border-[#34231f] shadow-[0_4px_0_#34231f] transition-transform cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#253244]"
          >
            {hud.roomMode === 'multiplayer' ? 'Enter Waiting Room' : 'Enter Ruins'}
          </button>

          <button
            type="button"
            onClick={(e) => {
              e.currentTarget.blur();
              handleCopyInvite();
            }}
            className="px-4 py-3 rounded-lg bg-[#f7eedc] hover:bg-[#efe1c6] text-[#253244] font-semibold text-sm border-2 border-[#3a495e] shadow-[0_3px_0_rgba(44,58,78,0.82)] transition-colors cursor-pointer whitespace-nowrap"
          >
            {copiedInvite ? 'Link Copied' : 'Copy Invite Link'}
          </button>
        </div>
      </div>

      {/* Quiet control hint + accessible legal links in bottom safe margin */}
      <div className="w-full flex flex-col items-center gap-1.5">
        <p
          className="text-xs md:text-sm font-semibold tracking-wide text-[#253244] text-center"
          style={{ textShadow: '0 1px 8px rgba(255, 250, 238, 0.95)' }}
        >
          Arrows / WASD Move · Space Jump · E Grab Duck / Red Block · Left Click Throw Duck · Move Mouse Look
        </p>
        <nav
          aria-label="Legal and privacy links"
          className="pointer-events-auto flex flex-wrap items-center justify-center gap-2 text-xs font-semibold text-[#253244]"
          style={{ textShadow: '0 1px 8px rgba(255, 250, 238, 0.95)' }}
        >
          <button
            type="button"
            data-testid="open-privacy-link"
            onClick={() => onOpenLegal('privacy')}
            className="underline hover:text-[#b8372b] cursor-pointer py-1 whitespace-nowrap"
          >
            Privacy Policy
          </button>
          <span aria-hidden="true">·</span>
          <button
            type="button"
            data-testid="open-cookies-link"
            onClick={() => onOpenLegal('cookies')}
            className="underline hover:text-[#b8372b] cursor-pointer py-1 whitespace-nowrap"
          >
            Cookies &amp; Storage
          </button>
          <span aria-hidden="true">·</span>
          <button
            type="button"
            onClick={() => onOpenLegal('terms')}
            className="underline hover:text-[#b8372b] cursor-pointer py-1 whitespace-nowrap"
          >
            Terms of Use
          </button>
          <span aria-hidden="true">·</span>
          <button
            type="button"
            onClick={() => onOpenLegal('imprint')}
            className="underline hover:text-[#b8372b] cursor-pointer py-1 whitespace-nowrap"
          >
            Legal Notice
          </button>
        </nav>
      </div>
    </div>
  );
};
