import React, { useEffect, useRef } from 'react';
import { ArrowRight } from 'lucide-react';
import { Reveal } from '../fx/Reveal';
import { usePrefersReducedMotion } from '../../hooks/useMotion';

interface GatekeeperCTAProps {
  onPrimary: () => void;
  primaryLabel: string;
  onDocs?: () => void;
}

export const GatekeeperCTA: React.FC<GatekeeperCTAProps> = ({ onPrimary, primaryLabel, onDocs }) => {
  const sectionRef = useRef<HTMLElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const reducedMotion = usePrefersReducedMotion();

  // Gentle parallax on the artwork
  useEffect(() => {
    if (reducedMotion) return;
    let frame = 0;
    const onScroll = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const section = sectionRef.current;
        const img = imgRef.current;
        if (!section || !img) return;
        const rect = section.getBoundingClientRect();
        const progress = (window.innerHeight - rect.top) / (window.innerHeight + rect.height);
        img.style.transform = `translate3d(0, ${(progress - 0.5) * -60}px, 0) scale(1.12)`;
      });
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', onScroll);
    };
  }, [reducedMotion]);

  return (
    <section ref={sectionRef} className="relative w-full max-w-site mx-auto px-4 sm:px-6 lg:px-8 pb-24">
      <Reveal>
        <div className="relative overflow-hidden chamfer min-h-[440px] grid md:grid-cols-2 bg-[#ef233c]">
          {/* Solid crimson field for the copy, artwork bleeding in from the right */}
          <div className="relative z-10 p-8 sm:p-14 flex flex-col justify-between gap-10 text-[#060505]">
            <div className="flex items-center justify-between font-mono text-[11px] uppercase tracking-[0.2em]">
              <span>§04 — Gatekeeper</span>
              <span className="font-[family-name:var(--font-jp)] text-base font-black tracking-normal">門番</span>
            </div>
            <div>
              <h2 className="font-[family-name:var(--font-display)] uppercase text-5xl sm:text-6xl font-bold leading-[0.9] tracking-tight">
                Put a blade
                <br />
                at your gate.
              </h2>
              <p className="mt-5 max-w-sm text-[15px] leading-relaxed text-[#060505]/75">
                One API key, one policy, one header. Point your gateway at Limitzz and every request gets a verdict before it gets an
                answer.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
            <button
              onClick={onPrimary}
              className="group inline-flex items-center gap-3 px-5 py-3.5 bg-[#060505] text-[#f2efe9] font-[family-name:var(--font-display)] font-bold uppercase tracking-[0.08em] text-sm shadow-[4px_4px_0_0_#5c0812] hover:-translate-x-px hover:-translate-y-px active:translate-x-1 active:translate-y-1 active:shadow-none transition-all cursor-pointer"
            >
              {primaryLabel}
              <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
            </button>
            {onDocs && (
              <button
                onClick={onDocs}
                className="font-[family-name:var(--font-display)] font-bold uppercase tracking-[0.08em] text-sm text-[#060505] underline decoration-2 underline-offset-4 hover:decoration-[#060505]/50"
              >
                Read the docs
              </button>
            )}
            </div>
          </div>

          <div className="relative min-h-[280px] md:min-h-0 overflow-hidden">
            <img
              ref={imgRef}
              src="/media/gatekeeper.jpg"
              alt="White-haired swordsman guarding the gate"
              loading="lazy"
              className="absolute inset-0 w-full h-full object-cover object-[72%_center] scale-110 will-change-transform"
            />
            <div aria-hidden className="absolute inset-y-0 left-0 w-24 bg-gradient-to-r from-[#ef233c] to-transparent" />
          </div>
        </div>
      </Reveal>
    </section>
  );
};
