import React from 'react';

interface TitleOverlayProps {
  onStart: () => void;
}

export const TitleOverlay: React.FC<TitleOverlayProps> = ({ onStart }) => {
  return (
    <div className="fixed inset-0 z-20 flex flex-col justify-between p-8 md:p-14 pointer-events-none">
      {/* Upper-left negative space lockup over sunlit sky & arches */}
      <div
        className="max-w-md pointer-events-auto rounded-2xl px-4 py-3 -mx-4 -my-3"
        style={{
          background:
            'radial-gradient(ellipse at 36% 45%, rgba(252, 247, 234, 0.72) 0%, rgba(252, 247, 234, 0.38) 56%, rgba(252, 247, 234, 0) 100%)',
        }}
      >
        <div className="mb-3">
          <svg
            viewBox="0 0 180 64"
            className="w-44 h-16 drop-shadow-[0_2px_10px_rgba(32,44,64,0.28)]"
            aria-hidden="true"
          >
            {/* Sunlit classical arch silhouette */}
            <path
              d="M16 58 V28 A26 26 0 0 1 68 28 V58 H55 V29 A13 13 0 0 0 29 29 V58 Z"
              fill="#efe0c2"
              stroke="#3a495e"
              strokeWidth="2.5"
              strokeLinejoin="round"
            />
            {/* Three stacked red cube stones inside the arch courtyard */}
            <rect x="86" y="42" width="16" height="16" rx="2" fill="#c94538" stroke="#3a495e" strokeWidth="2.2" />
            <rect x="86" y="25" width="16" height="16" rx="2" fill="#d95344" stroke="#3a495e" strokeWidth="2.2" />
            <rect x="86" y="8" width="16" height="16" rx="2" fill="#e56655" stroke="#3a495e" strokeWidth="2.2" />
            {/* Stepping stone beside the 3-stack */}
            <rect x="108" y="42" width="16" height="16" rx="2" fill="#c94538" stroke="#3a495e" strokeWidth="2.2" />
            {/* Sun disc & mossy vine accents */}
            <circle cx="144" cy="22" r="10" fill="#f2cf72" stroke="#3a495e" strokeWidth="2" />
            <path d="M24 18 Q36 22 44 14" fill="none" stroke="#7b9c3c" strokeWidth="3" strokeLinecap="round" />
          </svg>
        </div>

        <h1
          className="font-display text-5xl md:text-6xl font-bold tracking-tight text-[#1f2b3d] leading-[1.06]"
          style={{ textShadow: '0 2px 16px rgba(255, 250, 238, 0.96)' }}
        >
          Sunlit Ruins
        </h1>
        <p
          className="mt-3 text-base md:text-lg font-medium text-[#243449] leading-relaxed"
          style={{ textShadow: '0 1px 12px rgba(255, 250, 238, 0.96)' }}
        >
          Explore the quiet overgrown sanctuary, gather the red stones, and stack them skyward.
        </p>

        <div className="mt-7 flex items-center gap-4">
          <button
            type="button"
            data-start="true"
            onClick={(e) => {
              e.currentTarget.blur();
              onStart();
            }}
            className="px-7 py-3.5 rounded-lg bg-[#c94538] hover:bg-[#b5392d] active:translate-y-0.5 text-[#fffaf2] font-semibold text-base tracking-wide border-2 border-[#34231f] shadow-[0_4px_0_#34231f] transition-transform cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#253244]"
          >
            Enter Ruins
          </button>
        </div>
      </div>

      {/* Single flat borderless control hint line in bottom safe margin */}
      <div className="w-full flex justify-center">
        <p
          className="text-xs md:text-sm font-semibold tracking-wide text-[#253244]"
          style={{ textShadow: '0 1px 8px rgba(255, 250, 238, 0.95)' }}
        >
          Arrow Keys Move · Space Jump · E Pick Up / Place · Drag Mouse Look · Esc Pause
        </p>
      </div>
    </div>
  );
};
