import React, { useEffect, useRef } from 'react';
import { useAuth } from '../../context/AuthContext';
import { ArrowDown, ArrowUpRight } from 'lucide-react';
import { ShieldWall } from '../fx/ShieldWall';
import { usePrefersReducedMotion } from '../../hooks/useMotion';
import { usePlanLimits } from '../../hooks/usePlanLimits';

interface HeroSectionProps {
  onScrollToTest: () => void;
  onNavigateKeys: () => void;
  onOpenAuth: () => void;
}

const THREATS = [
  'DDoS floods',
  'Credential stuffing',
  'Scraper bots',
  'Quota abuse',
  'Burst storms',
  'Headless browsers',
  'Token replay',
  'Enumeration attacks',
];

const SPECS = [
  {
    title: 'One call to integrate',
    body: 'Your backend asks Limitzz before handling a request. Works from any language, no SDK.',
  },
  {
    title: 'Standard 429 responses',
    body: 'Limited callers get 429 Too Many Requests with a Retry-After time clients already understand.',
  },
  {
    title: 'Limit per IP, user or route',
    body: 'Give every caller their own allowance, or set one shared limit for an endpoint.',
  },
  {
    title: 'Try it free, no sign-up',
    body: 'Free test checks per device in the console below.',
  },
];

export const HeroSection: React.FC<HeroSectionProps> = ({
  onScrollToTest,
  onNavigateKeys,
  onOpenAuth,
}) => {
  const { isAuthenticated } = useAuth();
  const videoRef = useRef<HTMLVideoElement>(null);
  const reducedMotion = usePrefersReducedMotion();
  const { guestLifetimeChecks } = usePlanLimits();
  const specs = SPECS.map(spec =>
    spec.title === 'Try it free, no sign-up'
      ? { ...spec, body: `${guestLifetimeChecks.toLocaleString('en-US')} test checks per device in the console below.` }
      : spec
  );

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    if (reducedMotion) video.pause();
    else video.play().catch(() => {});
  }, [reducedMotion]);

  const handleKeyAction = () => {
    if (isAuthenticated) {
      onNavigateKeys();
    } else {
      onOpenAuth();
    }
  };

  return (
    <section className="relative w-full overflow-hidden">
      {/* Animated wallpaper */}
      <div aria-hidden className="absolute inset-0">
        <video
          ref={videoRef}
          className="absolute inset-0 w-full h-full object-cover object-[30%_center] opacity-60 grayscale-[0.35]"
          src="/media/hero-guardian.mp4"
          poster="/media/hero-guardian.jpg"
          autoPlay
          muted
          loop
          playsInline
        />
        <div className="absolute inset-0 bg-gradient-to-r from-[#060505]/95 via-[#060505]/70 to-[#060505]/30" />
        <div className="absolute inset-x-0 bottom-0 h-48 bg-gradient-to-t from-[#060505] to-transparent" />
      </div>

      <div className="relative z-10 max-w-site mx-auto px-4 sm:px-6 lg:px-8">
        {/* Meta rail */}
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 py-4 border-b border-white/[0.1] font-mono text-[10.5px] uppercase tracking-[0.18em] text-[#77716c]">
          <span>
            <span className="text-[#ef233c]">●</span> Limitzz — API protection
          </span>
          <span className="hidden sm:inline">Rate limits / Quotas / Abuse protection</span>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-12 lg:gap-16 items-end pt-14 pb-14 lg:pt-20">
          {/* Copy */}
          <div className="min-w-0 animate-in fade-in slide-in-from-bottom-4 duration-300">
            <h1 className="text-[#f2efe9]">
              <span className="flex items-start gap-4">
                <span
                  className="glitch w-min font-[family-name:var(--font-display)] uppercase font-bold tracking-[-0.02em] leading-[0.82] text-[clamp(4rem,11vw,8.75rem)]"
                  data-text="The Wall"
                >
                  The Wall
                </span>
                <span
                  aria-hidden
                  className="hidden sm:block font-[family-name:var(--font-jp)] font-black text-[#ef233c] text-2xl leading-none [writing-mode:vertical-rl] mt-2"
                >
                  防壁
                </span>
              </span>
              <span className="block mt-5 max-w-md text-2xl sm:text-[1.75rem] leading-snug font-medium text-[#c9c4bd]">
                between your clients and&nbsp;your&nbsp;APIs.
              </span>
            </h1>

            <p className="mt-7 max-w-md text-[15px] leading-relaxed text-[#8f8a85]">
              Limitzz checks every request before it reaches your service and turns away floods, brute-force attempts and quota
              abuse. Rate limits and quotas work today; bot detection and behavioural checks are coming next.
            </p>

            <div className="mt-9 flex flex-wrap items-center gap-x-8 gap-y-3">
              <button onClick={onScrollToTest} className="btn-slab chamfer chamfer-sm">
                Attack the wall
                <ArrowDown className="w-4 h-4" />
              </button>
              <button onClick={handleKeyAction} className="btn-line">
                {isAuthenticated ? 'Open key studio' : 'Get an API key'}
                <ArrowUpRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Live wall */}
          <div className="min-w-0 animate-in fade-in duration-300">
            <ShieldWall />
          </div>
        </div>

        {/* Spec strip */}
        <dl className="grid grid-cols-2 lg:grid-cols-4 border-t border-l border-white/[0.1] bg-[#060505]/70 backdrop-blur-sm">
          {specs.map((spec, i) => (
            <div key={spec.title} className="border-r border-b border-white/[0.1] px-5 py-5">
              <dt className="flex items-baseline gap-2.5 font-[family-name:var(--font-display)] uppercase text-base sm:text-lg font-bold text-[#f2efe9] leading-tight">
                <span className="font-mono text-[10px] text-[#ef233c] font-normal">{String(i + 1).padStart(2, '0')}</span>
                {spec.title}
              </dt>
              <dd className="mt-2 text-[13px] leading-snug text-[#8f8a85]">{spec.body}</dd>
            </div>
          ))}
        </dl>
      </div>

      {/* Threat register */}
      <div className="relative z-10 mt-14 border-y border-white/[0.08] bg-[#060505] overflow-hidden">
        <div className="flex w-max marquee py-3">
          {[...THREATS, ...THREATS].map((t, i) => (
            <span key={i} className="flex items-center gap-3 px-7 font-mono text-[11px] uppercase tracking-[0.22em] text-[#5f5a56]">
              <span className="text-[#ef233c]">403</span>
              {t}
            </span>
          ))}
        </div>
      </div>
    </section>
  );
};
