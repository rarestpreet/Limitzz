import React from 'react';
import { Reveal } from '../fx/Reveal';
import { SectionHead } from '../fx/SectionHead';

export const FeatureCards: React.FC = () => {
  const features = [
    {
      title: 'No limiter code to own',
      description:
        'Stop rebuilding rate limiting in every service. Make one call before your handler runs; we keep the counters, the clocks and the edge cases.',
      spec: 'POST /v1/check',
    },
    {
      title: 'Limits per user, IP or route',
      description:
        'Count per user so one heavy customer can’t starve the rest, per IP to stop floods, or per route to shield a fragile dependency. Or combine them.',
      spec: 'userId · clientIp · endpoint',
    },
    {
      title: 'Change limits without deploying',
      description:
        'Edit a policy in the dashboard and it applies to the next request. No redeploys, no config files scattered across services.',
      spec: 'policy studio',
    },
    {
      title: 'Responses clients already understand',
      description:
        'Allowed calls get 200. Limited calls get 429 with Retry-After and X-RateLimit headers, so well-behaved clients back off on their own.',
      spec: '200 | 429',
    },
  ];

  return (
    <section className="relative w-full py-24 px-4 sm:px-6 lg:px-8 max-w-site mx-auto">
      <Reveal>
        <SectionHead index="03" label="Why Limitzz" jp="理由" title="Protection you don’t have to build." />
      </Reveal>

      {/* Shared-border grid: lines belong to the grid, not to cards */}
      <div className="mt-10 grid grid-cols-1 md:grid-cols-2 border-l border-t border-white/[0.12]">
        {features.map((feat, idx) => (
          <Reveal key={feat.title} delay={idx * 80} className="border-r border-b border-white/[0.12]">
            <article className="group relative h-full p-7 sm:p-9 transition-colors hover:bg-[#ef233c]/[0.04]">
              <div className="flex items-start justify-between gap-6">
                <span className="font-[family-name:var(--font-display)] text-6xl font-bold leading-none text-transparent [-webkit-text-stroke:1px_#3a3330] group-hover:[-webkit-text-stroke:1px_#ef233c] transition-all">
                  {String(idx + 1).padStart(2, '0')}
                </span>
                <code className="font-mono text-[10.5px] text-[#77716c] text-right pt-1">{feat.spec}</code>
              </div>
              <h3 className="mt-8 text-xl font-semibold text-[#f2efe9]">{feat.title}</h3>
              <p className="mt-3 text-sm text-[#8f8a85] leading-relaxed max-w-md">{feat.description}</p>
            </article>
          </Reveal>
        ))}
      </div>
    </section>
  );
};
