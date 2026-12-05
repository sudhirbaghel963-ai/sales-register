import React, { useState, useEffect } from 'react';
import { DEFAULT_BUSINESS_NAME } from '../../types';

// Module-level singleton ensures the intro plays strictly on initial app launch
// and never replays during internal tab switches, modal toggles, auth changes, or re-renders.
let hasCompletedStartupIntro = false;

export const StartupIntro: React.FC = () => {
  const [visible, setVisible] = useState<boolean>(() => !hasCompletedStartupIntro);
  const [exiting, setExiting] = useState(false);

  useEffect(() => {
    if (hasCompletedStartupIntro) {
      return;
    }

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const exitDelayMs = prefersReducedMotion ? 300 : 1650;
    const hideDelayMs = prefersReducedMotion ? 550 : 2000;

    const exitTimer = setTimeout(() => {
      setExiting(true);
    }, exitDelayMs);

    const hideTimer = setTimeout(() => {
      hasCompletedStartupIntro = true;
      setVisible(false);
    }, hideDelayMs);

    return () => {
      clearTimeout(exitTimer);
      clearTimeout(hideTimer);
    };
  }, []);

  if (!visible) return null;

  return (
    <div
      role="status"
      aria-label={DEFAULT_BUSINESS_NAME}
      data-testid="startup-intro"
      className={`fixed inset-0 z-[100] flex flex-col items-center justify-center px-6 select-none print:hidden bg-[radial-gradient(circle_at_center,#FEF6EB_0%,#FAF4EC_52%,#F8FAFC_100%)] transition-all duration-[350ms] ease-out ${
        exiting ? 'opacity-0 scale-[1.015] pointer-events-none' : 'opacity-100 scale-100'
      }`}
    >
      <div className="relative flex flex-col items-center text-center max-w-xs sm:max-w-sm">
        {/* Subtle ambient warm glow behind logo */}
        <div
          aria-hidden="true"
          className="vm-intro-glow absolute -top-6 w-44 h-44 sm:w-52 sm:h-52 rounded-full blur-2xl pointer-events-none bg-[radial-gradient(circle,rgba(255,95,0,0.18)_0%,rgba(7,40,96,0.10)_55%,transparent_75%)]"
        />

        {/* Official VINOMANGAL ELECTRICALS Logo */}
        <div className="vm-intro-logo relative z-10 p-1.5 rounded-3xl bg-[#FEF6EB] shadow-[0_20px_50px_-14px_rgba(7,40,96,0.22)] ring-1 ring-[#E8DCCB]">
          <img
            src="/logo.png"
            alt="VINOMANGAL ELECTRICALS"
            width={128}
            height={128}
            decoding="sync"
            className="w-28 h-28 sm:w-32 sm:h-32 rounded-2xl object-contain bg-[#FEF6EB]"
          />
        </div>

        {/* Business Brand Name */}
        <div className="vm-intro-title relative z-10 mt-5 space-y-1">
          <h1 className="text-base sm:text-lg font-extrabold tracking-[0.14em] uppercase text-[#072860]">
            VINOMANGAL ELECTRICALS
          </h1>
          <p className="text-[11px] sm:text-xs font-medium text-slate-500 tracking-wide">
            Sales Register &amp; Digital Ledger
          </p>
        </div>
      </div>
    </div>
  );
};
