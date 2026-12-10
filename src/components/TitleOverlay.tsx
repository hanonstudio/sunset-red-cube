import React, { useEffect, useState } from 'react';
import { normalizeFourCharCode } from '../game/peerMultiplayer';
import type { CharacterKind, HudSnapshot } from '../game/types';
import type { LegalTab } from './LegalModal';

interface TitleOverlayProps {
  hud: HudSnapshot;
  onSelectCharacter: (character: CharacterKind, name?: string) => void;
  onPlayVsAi: () => void;
  onCreatePeerRoom: () => void;
  onJoinPeerRoom: (roomCode: string) => void;
  onCancelPeer: () => void;
  onOpenLegal: (tab: LegalTab) => void;
}

function getInvitePeerCodeFromUrl(): string {
  if (typeof window === 'undefined') return '';
  const raw = new URLSearchParams(window.location.search).get('peer') ?? '';
  return normalizeFourCharCode(raw);
}

export const TitleOverlay: React.FC<TitleOverlayProps> = ({
  hud,
  onSelectCharacter,
  onPlayVsAi,
  onCreatePeerRoom,
  onJoinPeerRoom,
  onCancelPeer,
  onOpenLegal,
}) => {
  const [menuView, setMenuView] = useState<'main' | 'p2p'>(() =>
    getInvitePeerCodeFromUrl().length === 4 ? 'p2p' : 'main',
  );
  const [nameInput, setNameInput] = useState(hud.playerName);
  const [joinCodeInput, setJoinCodeInput] = useState(() => getInvitePeerCodeFromUrl());
  const [copiedCode, setCopiedCode] = useState(false);

  useEffect(() => {
    setNameInput(hud.playerName);
  }, [hud.playerName]);

  const commitNickname = (): string => {
    const clean = nameInput.trim().slice(0, 16) || (hud.character === 'girl' ? 'Maya' : 'Leo');
    setNameInput(clean);
    if (clean !== hud.playerName) {
      onSelectCharacter(hud.character, clean);
    }
    return clean;
  };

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

  const handleCopyRoomInvite = async () => {
    const code = hud.roomCode;
    const url = new URL(window.location.href);
    url.searchParams.set('peer', code);
    try {
      await navigator.clipboard.writeText(url.toString());
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 1800);
    } catch {
      // Clipboard blocked in restricted iframe
    }
  };

  const handleBackToMain = () => {
    onCancelPeer();
    setMenuView('main');
  };

  const isHostingWaiting =
    hud.peerRole === 'host' && (hud.peerStatus === 'creating' || hud.peerStatus === 'waiting');
  const isJoining = hud.peerRole === 'guest' && hud.peerStatus === 'joining';

  return (
    <div className="fixed inset-0 z-20 flex flex-col justify-between p-6 md:p-10 pointer-events-none">
      {/* Start Menu Card floating over orbiting sunlit ruins */}
      <div
        className="w-full max-w-md pointer-events-auto rounded-2xl border-2 border-[#3a495e] bg-[#f7eedc]/95 px-6 py-5 shadow-[0_8px_0_rgba(37,50,68,0.82)] text-[#253244]"
      >
        <div className="flex items-center gap-3.5">
          <svg
            viewBox="0 0 180 64"
            className="w-24 h-9 shrink-0"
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
          </svg>
          <div>
            <h1 className="font-display text-3xl font-bold tracking-tight text-[#1f2b3d] leading-none">
              Sunlit Ruins
            </h1>
            <p className="mt-1 text-xs font-medium text-[#4e6076]">
              Duck dodgeball &amp; red-block strategy in ancient ruins
            </p>
          </div>
        </div>

        {/* Character & Nickname Row */}
        <div className="mt-4 grid grid-cols-2 gap-2.5">
          <button
            type="button"
            data-testid="select-boy"
            onClick={(e) => {
              e.currentTarget.blur();
              handleChooseCharacter('boy');
            }}
            className={`px-3 py-2 rounded-xl border-2 text-left transition-colors cursor-pointer flex items-center gap-2.5 ${
              hud.character === 'boy'
                ? 'border-[#34231f] bg-[#fffaf0] shadow-[0_3px_0_#34231f] text-[#1f2b3d]'
                : 'border-[#cbb899] bg-[#efe3cb]/80 hover:bg-[#efe3cb] text-[#45566c]'
            }`}
          >
            <svg viewBox="0 0 32 32" className="w-7 h-7 shrink-0" aria-hidden="true">
              <circle cx="16" cy="18" r="10" fill="#e4b292" stroke="#34231f" strokeWidth="2" />
              <path d="M6 15 C6 8 26 8 26 15 Z" fill="#e6b844" stroke="#34231f" strokeWidth="2" />
              <ellipse cx="16" cy="15" rx="7" ry="2.6" fill="#e2702c" stroke="#34231f" strokeWidth="1.6" />
              <circle cx="12.5" cy="19" r="2" fill="#fffef9" stroke="#34231f" strokeWidth="1.4" />
              <circle cx="19.5" cy="19" r="2" fill="#fffef9" stroke="#34231f" strokeWidth="1.4" />
            </svg>
            <span className="text-xs font-bold truncate">Duck Cap Boy</span>
          </button>

          <button
            type="button"
            data-testid="select-girl"
            onClick={(e) => {
              e.currentTarget.blur();
              handleChooseCharacter('girl');
            }}
            className={`px-3 py-2 rounded-xl border-2 text-left transition-colors cursor-pointer flex items-center gap-2.5 ${
              hud.character === 'girl'
                ? 'border-[#34231f] bg-[#fffaf0] shadow-[0_3px_0_#34231f] text-[#1f2b3d]'
                : 'border-[#cbb899] bg-[#efe3cb]/80 hover:bg-[#efe3cb] text-[#45566c]'
            }`}
          >
            <svg viewBox="0 0 32 32" className="w-7 h-7 shrink-0" aria-hidden="true">
              <path d="M6 17 C6 24 8 28 11 28 L21 28 C24 28 26 24 26 17 Z" fill="#7a4e30" />
              <circle cx="16" cy="18" r="9.5" fill="#f1c2a0" stroke="#34231f" strokeWidth="2" />
              <path d="M5 14 L27 14 L24 7 L8 7 Z" fill="#f38f3c" stroke="#34231f" strokeWidth="2" strokeLinejoin="round" />
              <path d="M3 15 Q16 12 29 15" fill="none" stroke="#f38f3c" strokeWidth="3.5" strokeLinecap="round" />
              <circle cx="12.5" cy="19" r="2" fill="#fffef9" stroke="#34231f" strokeWidth="1.4" />
              <circle cx="19.5" cy="19" r="2" fill="#fffef9" stroke="#34231f" strokeWidth="1.4" />
            </svg>
            <span className="text-xs font-bold truncate">Bucket Hat Girl</span>
          </button>
        </div>

        <label className="block mt-3">
          <span className="block text-[11px] font-semibold text-[#4e6076] mb-1">
            Nickname (Optional, no real name)
          </span>
          <input
            type="text"
            value={nameInput}
            maxLength={16}
            onChange={(e) => setNameInput(e.target.value)}
            onBlur={commitNickname}
            className="w-full px-3 py-2 rounded-lg border-2 border-[#cbb899] bg-[#fffaf0] text-sm font-semibold text-[#1f2b3d] focus:outline-none focus:border-[#3a495e]"
            placeholder="Nickname"
          />
        </label>

        {menuView === 'main' ? (
          <div className="mt-5 flex flex-col gap-3">
            <button
              type="button"
              data-testid="play-vs-ai"
              data-start="true"
              onClick={(e) => {
                e.currentTarget.blur();
                commitNickname();
                onPlayVsAi();
              }}
              className="w-full px-5 py-3.5 rounded-xl bg-[#c94538] hover:bg-[#b5392d] active:translate-y-0.5 text-[#fffaf2] font-bold text-base border-2 border-[#34231f] shadow-[0_4px_0_#34231f] transition-transform cursor-pointer whitespace-nowrap"
            >
              Play vs. AI Bot
            </button>

            <button
              type="button"
              data-testid="play-vs-real"
              onClick={(e) => {
                e.currentTarget.blur();
                commitNickname();
                setMenuView('p2p');
              }}
              className="w-full px-5 py-3.5 rounded-xl bg-[#f7cf34] hover:bg-[#eec11d] active:translate-y-0.5 text-[#1f2b3d] font-bold text-base border-2 border-[#34231f] shadow-[0_4px_0_#34231f] transition-transform cursor-pointer whitespace-nowrap"
            >
              Play vs. Real Player
            </button>
          </div>
        ) : (
          <div className="mt-4 pt-4 border-t border-[#d8c7aa]" data-testid="p2p-room-panel">
            <div className="flex items-center justify-between mb-3">
              <button
                type="button"
                onClick={handleBackToMain}
                className="text-xs font-bold text-[#4e6076] hover:text-[#1f2b3d] cursor-pointer py-1"
              >
                &larr; Back to Modes
              </button>
              <span className="text-xs font-bold text-[#253244]">Online Peer-to-Peer</span>
            </div>

            {isHostingWaiting ? (
              <div className="rounded-xl border-2 border-[#3a495e] bg-[#fffaf0] p-4 text-center">
                <div className="text-xs font-semibold text-[#56677d]">Share this 4-character Room Code</div>
                <div
                  data-testid="created-room-code"
                  className="mt-1.5 font-mono tabular-nums text-3xl font-bold tracking-[0.24em] text-[#b8372b]"
                >
                  {hud.roomCode}
                </div>
                <div
                  data-testid="waiting-opponent-label"
                  className="mt-2 text-sm font-bold text-[#253244]"
                >
                  {hud.peerStatus === 'creating' ? 'Creating room...' : 'Waiting for opponent...'}
                </div>
                <div className="mt-3 flex items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={handleCopyRoomInvite}
                    className="px-3.5 py-2 rounded-lg border-2 border-[#3a495e] bg-[#efe3cb] hover:bg-[#e5d2ad] text-xs font-bold cursor-pointer whitespace-nowrap"
                  >
                    {copiedCode ? 'Invite Copied' : 'Copy Invite Link'}
                  </button>
                  <button
                    type="button"
                    onClick={onCancelPeer}
                    className="px-3.5 py-2 rounded-lg border-2 border-[#cbb899] bg-transparent hover:bg-[#efe3cb] text-xs font-bold text-[#56677d] cursor-pointer whitespace-nowrap"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex flex-col gap-3">
                <button
                  type="button"
                  data-testid="create-room-btn"
                  disabled={isJoining}
                  onClick={(e) => {
                    e.currentTarget.blur();
                    commitNickname();
                    onCreatePeerRoom();
                  }}
                  className="w-full px-5 py-3 rounded-xl bg-[#f7cf34] hover:bg-[#eec11d] disabled:opacity-60 text-[#1f2b3d] font-bold text-sm border-2 border-[#34231f] shadow-[0_3px_0_#34231f] cursor-pointer whitespace-nowrap"
                >
                  Create Room
                </button>

                <div className="flex items-center gap-3 text-xs font-semibold text-[#6b7b8f]">
                  <span className="flex-1 h-px bg-[#d8c7aa]" />
                  <span>or Join Room</span>
                  <span className="flex-1 h-px bg-[#d8c7aa]" />
                </div>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    commitNickname();
                    onJoinPeerRoom(joinCodeInput);
                  }}
                  className="flex items-center gap-2"
                >
                  <input
                    type="text"
                    data-testid="join-room-input"
                    value={joinCodeInput}
                    maxLength={4}
                    onChange={(e) => setJoinCodeInput(normalizeFourCharCode(e.target.value))}
                    placeholder="CODE"
                    aria-label="4-character Room Code"
                    className="flex-1 min-w-0 px-3 py-2.5 rounded-lg border-2 border-[#3a495e] bg-[#fffaf0] font-mono tabular-nums text-center text-base font-bold tracking-[0.22em] uppercase text-[#1f2b3d] focus:outline-none focus:border-[#c94538]"
                  />
                  <button
                    type="submit"
                    data-testid="join-room-btn"
                    disabled={isJoining || joinCodeInput.length !== 4}
                    className="px-5 py-2.5 rounded-xl bg-[#c94538] hover:bg-[#b5392d] disabled:opacity-55 text-[#fffaf2] font-bold text-sm border-2 border-[#34231f] shadow-[0_3px_0_#34231f] cursor-pointer whitespace-nowrap shrink-0"
                  >
                    {isJoining ? 'Joining...' : 'Join'}
                  </button>
                </form>

                {hud.peerError && (
                  <p className="text-xs font-bold text-[#b8372b] text-center" role="alert">
                    {hud.peerError}
                  </p>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Quiet control hint + accessible legal links in bottom safe margin */}
      <div className="w-full flex flex-col items-center gap-1.5">
        <p
          className="text-xs md:text-sm font-semibold tracking-wide text-[#253244] text-center"
          style={{ textShadow: '0 1px 8px rgba(255, 250, 238, 0.95)' }}
        >
          WASD Move · Space Jump · E / Right-Click Grab · Left-Click Throw · ESC Pause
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
