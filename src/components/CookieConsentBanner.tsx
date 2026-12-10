import React from 'react';
import type { ConsentPreferences } from '../legal/consentStorage';
import type { LegalTab } from './LegalModal';

interface CookieConsentBannerProps {
  consent: ConsentPreferences;
  onAcceptAll: () => void;
  onEssentialOnly: () => void;
  onOpenLegal: (tab: LegalTab) => void;
}

export const CookieConsentBanner: React.FC<CookieConsentBannerProps> = ({
  consent,
  onAcceptAll,
  onEssentialOnly,
  onOpenLegal,
}) => {
  if (consent.decided) return null;

  return (
    <aside
      aria-label="Privacy and cookie preferences"
      data-testid="cookie-consent-banner"
      className="fixed bottom-4 right-4 left-4 md:left-auto md:w-[440px] z-30 pointer-events-auto rounded-2xl border-2 border-[#3a495e] bg-[#f7eedc]/97 p-4 shadow-[0_6px_0_rgba(37,50,68,0.85)] text-[#253244]"
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-bold text-[#1f2b3d] leading-snug">
            Privacy &amp; Browser Storage
          </h2>
          <p className="mt-1 text-xs leading-relaxed text-[#425368]">
            Sunlit Ruins uses <strong>zero tracking cookies, ads, or third-party CDNs</strong>.
            Multiplayer state lives only in temporary server memory. With your permission, we can
            store your audio mute and character choice locally on your device.
          </p>
          {consent.gpcDetected && (
            <p className="mt-1.5 text-[11px] font-semibold text-[#7a3f15]">
              Global Privacy Control / Do Not Track signal detected — optional storage is off by default.
            </p>
          )}
        </div>
      </div>

      {/* Equal-prominence Accept / Essential Only buttons per EU EDPB & CNIL rules */}
      <div className="mt-3 grid grid-cols-2 gap-2">
        <button
          type="button"
          data-testid="consent-essential-only"
          onClick={(e) => {
            e.currentTarget.blur();
            onEssentialOnly();
          }}
          className="min-h-[42px] px-3 py-2 rounded-lg border-2 border-[#34231f] bg-[#efe3cb] hover:bg-[#e5d4b2] text-[#1f2b3d] text-xs font-bold cursor-pointer transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#253244]"
        >
          Essential Only
        </button>
        <button
          type="button"
          data-testid="consent-accept-all"
          onClick={(e) => {
            e.currentTarget.blur();
            onAcceptAll();
          }}
          className="min-h-[42px] px-3 py-2 rounded-lg border-2 border-[#34231f] bg-[#f7cf34] hover:bg-[#eec11d] text-[#1f2b3d] text-xs font-bold cursor-pointer transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#253244]"
        >
          Accept Optional Storage
        </button>
      </div>

      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] font-semibold text-[#425368]">
        <button
          type="button"
          onClick={() => onOpenLegal('cookies')}
          className="underline hover:text-[#1f2b3d] cursor-pointer py-1"
        >
          Manage Preferences
        </button>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onOpenLegal('privacy')}
            className="underline hover:text-[#1f2b3d] cursor-pointer py-1"
          >
            Privacy Policy
          </button>
          <span aria-hidden="true">·</span>
          <button
            type="button"
            onClick={() => onOpenLegal('terms')}
            className="underline hover:text-[#1f2b3d] cursor-pointer py-1"
          >
            Terms
          </button>
        </div>
      </div>
    </aside>
  );
};
