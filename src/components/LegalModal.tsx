import React, { useEffect, useState } from 'react';
import type { ConsentPreferences } from '../legal/consentStorage';
import { LEGAL_CONFIG } from '../legal/legalConfig';

export type LegalTab = 'privacy' | 'cookies' | 'terms' | 'imprint';

interface LegalModalProps {
  isOpen: boolean;
  initialTab: LegalTab;
  consent: ConsentPreferences;
  onClose: () => void;
  onSaveConsent: (functional: boolean) => void;
  onClearAllData: () => void;
}

const TABS: Array<{ id: LegalTab; label: string }> = [
  { id: 'privacy', label: 'Privacy Policy' },
  { id: 'cookies', label: 'Cookies & Storage' },
  { id: 'terms', label: 'Terms of Use' },
  { id: 'imprint', label: 'Legal Notice' },
];

export const LegalModal: React.FC<LegalModalProps> = ({
  isOpen,
  initialTab,
  consent,
  onClose,
  onSaveConsent,
  onClearAllData,
}) => {
  const [activeTab, setActiveTab] = useState<LegalTab>(initialTab);
  const [functionalEnabled, setFunctionalEnabled] = useState<boolean>(consent.functional);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab, isOpen]);

  useEffect(() => {
    setFunctionalEnabled(consent.functional);
  }, [consent.functional, isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#1f2b3d]/55 p-4 md:p-6 pointer-events-auto"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="legal-modal-title"
        data-testid="legal-modal"
        className="w-full max-w-3xl max-h-[88vh] flex flex-col rounded-2xl border-2 border-[#3a495e] bg-[#f7eedc] shadow-[0_10px_0_rgba(37,50,68,0.88)] text-[#253244] overflow-hidden"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-4 px-5 py-4 border-b border-[#cbb899] bg-[#efe3cb]">
          <div>
            <h2 id="legal-modal-title" className="font-display text-2xl font-bold text-[#1f2b3d]">
              Legal, Privacy &amp; Cookie Information
            </h2>
            <p className="text-xs text-[#52647a] mt-0.5">
              {LEGAL_CONFIG.appName} · Effective {LEGAL_CONFIG.lastUpdated} · EU (GDPR / ePrivacy) &amp; US Compliance
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close legal information"
            className="min-w-[44px] min-h-[44px] px-3 rounded-lg border-2 border-[#3a495e] bg-[#f7eedc] hover:bg-[#e5d4b2] text-sm font-bold text-[#1f2b3d] cursor-pointer transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#253244]"
          >
            Close
          </button>
        </div>

        {/* Navigation Tabs */}
        <div
          role="tablist"
          aria-label="Legal document sections"
          className="flex flex-wrap gap-1.5 px-5 py-2.5 border-b border-[#cbb899] bg-[#f4e8d2]"
        >
          {TABS.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                data-testid={`legal-tab-${tab.id}`}
                onClick={() => {
                  setActiveTab(tab.id);
                  setStatusNotice(null);
                }}
                className={`px-3.5 py-2 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#253244] ${
                  active
                    ? 'bg-[#253244] text-[#fffaf2]'
                    : 'bg-[#efe3cb] text-[#3a495e] hover:bg-[#e5d2ae]'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Scrollable Document Body */}
        <div className="flex-1 overflow-y-auto px-5 py-5 space-y-5 text-sm leading-relaxed text-[#2d3c50]">
          {activeTab === 'privacy' && (
            <section className="space-y-4">
              <div>
                <h3 className="font-display text-lg font-bold text-[#1f2b3d]">1. Who Operates This App (Data Controller)</h3>
                <p className="mt-1">
                  <strong>{LEGAL_CONFIG.operatorName}</strong> ({LEGAL_CONFIG.operatorAddress}) operates{' '}
                  <strong>{LEGAL_CONFIG.appName}</strong>. For privacy inquiries or rights requests under EU/UK or US law,
                  contact: <strong>{LEGAL_CONFIG.contactEmail}</strong>.
                </p>
              </div>

              <hr className="border-[#cbb899]" />

              <div>
                <h3 className="font-display text-lg font-bold text-[#1f2b3d]">2. Data We Process &amp; Data Minimization</h3>
                <p className="mt-1">
                  We built {LEGAL_CONFIG.appName} without user accounts, emails, passwords, payment forms, analytics trackers,
                  or advertising SDKs. All fonts and 3D assets are self-hosted directly from this site (no Google Fonts or
                  third-party CDN requests that leak your IP address).
                </p>
                <ul className="mt-2 list-disc pl-5 space-y-1.5">
                  <li>
                    <strong>Real-Time Multiplayer Session Data (Volatile RAM Only):</strong> When connected to the{' '}
                    <code>/ws</code> game server, we process a temporary random session ID, your chosen avatar
                    (Boy or Girl), sanitized display nickname (max 16 characters), room code, and in-game spatial/combat
                    coordinates. This data lives strictly in server memory during your session and is permanently deleted
                    when you disconnect or the room empties.
                  </li>
                  <li>
                    <strong>Technical Transit Data:</strong> Standard network routing headers (such as IP address and
                    WebSocket upgrade metadata) are processed in transit by our hosting infrastructure ({LEGAL_CONFIG.hostingRegion})
                    to deliver the game and enforce payload/rate protections. We do not write player IP addresses to a
                    user profile or persistent database.
                  </li>
                  <li>
                    <strong>Browser Storage (Local Only):</strong> Depending on your consent settings, your browser may store
                    only your privacy preference and optional mute/character settings locally.
                  </li>
                </ul>
              </div>

              <hr className="border-[#cbb899]" />

              <div>
                <h3 className="font-display text-lg font-bold text-[#1f2b3d]">3. Legal Bases (EU / UK GDPR)</h3>
                <ul className="mt-1.5 list-disc pl-5 space-y-1">
                  <li>
                    <strong>Performance of Service (Art. 6(1)(b) GDPR):</strong> Processing temporary WebSocket room state,
                    nickname, and avatar needed to run multiplayer rooms you choose to join.
                  </li>
                  <li>
                    <strong>Legitimate Interests (Art. 6(1)(f) GDPR):</strong> Security headers, payload limits, and
                    abuse prevention to keep rooms stable and safe for players.
                  </li>
                  <li>
                    <strong>Consent (Art. 6(1)(a) GDPR &amp; ePrivacy Art. 5(3)):</strong> Saving optional functional
                    preferences in browser storage, which you can decline or withdraw at any time.
                  </li>
                </ul>
              </div>

              <hr className="border-[#cbb899]" />

              <div>
                <h3 className="font-display text-lg font-bold text-[#1f2b3d]">4. EU / UK Privacy Rights</h3>
                <p className="mt-1">
                  If you are in the EEA, UK, or Switzerland, you have the right to request access (Art. 15), rectification
                  (Art. 16), erasure (Art. 17), restriction (Art. 18), data portability (Art. 20), to object (Art. 21),
                  to withdraw consent at any time without affecting prior processing (Art. 7(3)), and to lodge a complaint
                  with your local Data Protection Supervisory Authority (Art. 77).
                </p>
              </div>

              <hr className="border-[#cbb899]" />

              <div>
                <h3 className="font-display text-lg font-bold text-[#1f2b3d]">
                  5. US State Privacy Notice (California CCPA/CPRA, VA, CO, CT, UT, TX)
                </h3>
                <p className="mt-1">
                  <strong>We Do Not Sell or Share Personal Information:</strong> {LEGAL_CONFIG.operatorName} does not sell
                  personal information for monetary or other valuable consideration, nor share personal information for
                  cross-context behavioral advertising. We do not collect or process sensitive personal information.
                  We recognize browser <strong>Global Privacy Control (GPC)</strong> signals automatically. Eligible US
                  residents have the right to know/access, delete, correct inaccurate data, and be free from discrimination
                  for exercising privacy rights.
                </p>
              </div>

              <hr className="border-[#cbb899]" />

              <div>
                <h3 className="font-display text-lg font-bold text-[#1f2b3d]">
                  6. Children&apos;s Privacy (US COPPA &amp; EU GDPR Art. 8)
                </h3>
                <p className="mt-1">{LEGAL_CONFIG.minimumAgeNotice}</p>
              </div>
            </section>
          )}

          {activeTab === 'cookies' && (
            <section className="space-y-4">
              <div>
                <h3 className="font-display text-lg font-bold text-[#1f2b3d]">Cookies &amp; Local Browser Storage Inventory</h3>
                <p className="mt-1">
                  Under EU ePrivacy Directive Art. 5(3) and US state privacy rules, we disclose every storage item placed
                  on your device. <strong>This web app sets zero HTTP cookies</strong> and loads zero third-party analytics
                  or advertising scripts.
                </p>
              </div>

              <div className="overflow-x-auto rounded-xl border border-[#cbb899] bg-[#fffaf0]">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#efe3cb] text-[#1f2b3d] border-b border-[#cbb899]">
                    <tr>
                      <th className="px-3 py-2.5 font-bold">Key / Mechanism</th>
                      <th className="px-3 py-2.5 font-bold">Category</th>
                      <th className="px-3 py-2.5 font-bold">Purpose</th>
                      <th className="px-3 py-2.5 font-bold">Retention</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#e4d5bc]">
                    <tr>
                      <td className="px-3 py-2.5 font-mono text-[11px]">HTTP Cookies</td>
                      <td className="px-3 py-2.5">None</td>
                      <td className="px-3 py-2.5">No HTTP cookies are set by the server or client.</td>
                      <td className="px-3 py-2.5 tabular-nums">0 days</td>
                    </tr>
                    <tr>
                      <td className="px-3 py-2.5 font-mono text-[11px]">sunlit_ruins_consent_v1</td>
                      <td className="px-3 py-2.5 font-semibold">Strictly Necessary (localStorage)</td>
                      <td className="px-3 py-2.5">Records your privacy choice so the banner respects your decision.</td>
                      <td className="px-3 py-2.5 tabular-nums">Until cleared</td>
                    </tr>
                    <tr>
                      <td className="px-3 py-2.5 font-mono text-[11px]">sunlit_ruins_prefs_v1</td>
                      <td className="px-3 py-2.5 font-semibold">Optional Functional (localStorage)</td>
                      <td className="px-3 py-2.5">Remembers preferred character (Boy/Girl) and audio mute setting.</td>
                      <td className="px-3 py-2.5 tabular-nums">Until disabled or cleared</td>
                    </tr>
                  </tbody>
                </table>
              </div>

              {/* Live Preference Controls */}
              <div className="rounded-xl border border-[#cbb899] bg-[#efe3cb] p-4 space-y-3">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <div className="font-bold text-[#1f2b3d]">Strictly Necessary Storage</div>
                    <p className="text-xs text-[#425368]">
                      Required to remember your consent settings and connect to your chosen multiplayer room.
                    </p>
                  </div>
                  <span className="text-xs font-bold text-[#253244] whitespace-nowrap">Always Active</span>
                </div>

                <hr className="border-[#cbb899]" />

                <div className="flex items-center justify-between gap-4">
                  <div>
                    <label htmlFor="toggle-functional-storage" className="font-bold text-[#1f2b3d] cursor-pointer">
                      Optional Functional Preferences
                    </label>
                    <p className="text-xs text-[#425368]">
                      Stores audio mute and selected character locally. Automatically disabled when GPC/DNT is active.
                    </p>
                  </div>
                  <input
                    id="toggle-functional-storage"
                    type="checkbox"
                    checked={functionalEnabled}
                    disabled={consent.gpcDetected}
                    onChange={(e) => setFunctionalEnabled(e.target.checked)}
                    className="w-5 h-5 accent-[#c94538] cursor-pointer disabled:opacity-50"
                  />
                </div>

                {consent.gpcDetected && (
                  <p className="text-xs font-semibold text-[#7a3f15]">
                    Global Privacy Control / Do Not Track is enabled in your browser, keeping optional storage off.
                  </p>
                )}

                <div className="flex flex-wrap items-center gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      onSaveConsent(false);
                      setFunctionalEnabled(false);
                      setStatusNotice('Saved: Essential Only (optional storage removed).');
                    }}
                    className="min-h-[40px] px-4 py-2 rounded-lg border-2 border-[#34231f] bg-[#f7eedc] hover:bg-[#e5d4b2] text-xs font-bold cursor-pointer"
                  >
                    Reject Optional (Essential Only)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const nextVal = consent.gpcDetected ? false : functionalEnabled;
                      onSaveConsent(nextVal);
                      setStatusNotice(
                        nextVal
                          ? 'Saved: Optional functional storage enabled.'
                          : 'Saved: Essential Only.',
                      );
                    }}
                    className="min-h-[40px] px-4 py-2 rounded-lg border-2 border-[#34231f] bg-[#f7cf34] hover:bg-[#eec11d] text-xs font-bold cursor-pointer"
                  >
                    Save Preferences
                  </button>
                  <button
                    type="button"
                    data-testid="clear-local-data-btn"
                    onClick={() => {
                      onClearAllData();
                      setFunctionalEnabled(false);
                      setStatusNotice('All local browser storage for this app has been erased.');
                    }}
                    className="min-h-[40px] px-4 py-2 rounded-lg border-2 border-[#8f382e] bg-[#fdf0eb] hover:bg-[#f8dfd5] text-[#6e241b] text-xs font-bold cursor-pointer"
                  >
                    Clear All Local Data
                  </button>
                </div>

                {statusNotice && (
                  <p className="text-xs font-bold text-[#1f2b3d]" role="status">
                    {statusNotice}
                  </p>
                )}
              </div>
            </section>
          )}

          {activeTab === 'terms' && (
            <section className="space-y-4">
              <div>
                <h3 className="font-display text-lg font-bold text-[#1f2b3d]">1. Acceptance &amp; Scope</h3>
                <p className="mt-1">
                  By accessing or playing {LEGAL_CONFIG.appName}, you agree to these Terms of Use. If you are under the
                  age of majority in your jurisdiction, a parent or legal guardian must review and accept these terms on
                  your behalf.
                </p>
              </div>

              <hr className="border-[#cbb899]" />

              <div>
                <h3 className="font-display text-lg font-bold text-[#1f2b3d]">2. Fair Play &amp; Acceptable Conduct</h3>
                <ul className="mt-1.5 list-disc pl-5 space-y-1">
                  <li>Do not enter real full names, contact details, or personal identifiers into Nickname or Room fields.</li>
                  <li>Do not use offensive, harassing, discriminatory, or unlawful nicknames or room codes.</li>
                  <li>Do not tamper with WebSocket packets, flood rooms, or disrupt availability for other players.</li>
                  <li>Single-player rooms feature an automated AI opponent clearly marked with &ldquo;(Bot)&rdquo;.</li>
                </ul>
              </div>

              <hr className="border-[#cbb899]" />

              <div>
                <h3 className="font-display text-lg font-bold text-[#1f2b3d]">3. Intellectual Property</h3>
                <p className="mt-1">
                  All game code, procedural graphics, audio recordings, and 3D character models are owned by{' '}
                  {LEGAL_CONFIG.operatorName} or used under applicable open-source/creative licenses. You receive a
                  revocable, non-exclusive, non-commercial license to play in your web browser.
                </p>
              </div>

              <hr className="border-[#cbb899]" />

              <div>
                <h3 className="font-display text-lg font-bold text-[#1f2b3d]">
                  4. Disclaimers &amp; Consumer Rights (US &amp; EU/UK Carve-Out)
                </h3>
                <p className="mt-1">
                  To the maximum extent permitted by applicable law, the game is provided &ldquo;as is&rdquo; and
                  &ldquo;as available&rdquo; without warranties of uninterrupted uptime.
                </p>
                <p className="mt-1.5">
                  <strong>Mandatory EU / UK Consumer Protection Notice:</strong> Nothing in these Terms excludes or limits
                  liability for death or personal injury caused by negligence, fraud or fraudulent misrepresentation,
                  willful misconduct, gross negligence, or any statutory consumer rights that cannot lawfully be waived
                  under the laws of the European Union, EEA Member States, the United Kingdom, or your state of residence.
                </p>
              </div>
            </section>
          )}

          {activeTab === 'imprint' && (
            <section className="space-y-4">
              <div>
                <h3 className="font-display text-lg font-bold text-[#1f2b3d]">
                  Legal Notice / Publisher Information (EU DSA &amp; DDG § 5)
                </h3>
                <p className="mt-1">
                  Information provided pursuant to EU Digital Services Act (Regulation (EU) 2022/2065, Art. 11–12),
                  e-Commerce transparency obligations, and equivalent US disclosure standards:
                </p>
                <div className="mt-3 rounded-xl border border-[#cbb899] bg-[#fffaf0] p-4 space-y-1.5 text-xs">
                  <div><strong>Publisher / Operator:</strong> {LEGAL_CONFIG.operatorName}</div>
                  <div><strong>Registered Address:</strong> {LEGAL_CONFIG.operatorAddress}</div>
                  <div><strong>Direct Contact &amp; DSA Single Point of Contact:</strong> {LEGAL_CONFIG.contactEmail}</div>
                  <div><strong>EU / UK Representative (GDPR Art. 27):</strong> {LEGAL_CONFIG.euRepresentative}</div>
                  <div><strong>Hosting Region:</strong> {LEGAL_CONFIG.hostingRegion}</div>
                </div>
              </div>

              <hr className="border-[#cbb899]" />

              <div>
                <h3 className="font-display text-lg font-bold text-[#1f2b3d]">Open-Source &amp; Self-Hosted Font Notices</h3>
                <p className="mt-1">
                  Typography uses self-hosted <em>Fraunces</em> and <em>Plus Jakarta Sans</em> font packages licensed
                  under the SIL Open Font License 1.1, served locally from the application origin without external CDN
                  calls. Interactive 3D rendering uses Three.js (MIT License).
                </p>
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
};
