import React from 'react';
import { Reveal } from '../fx/Reveal';
import { SectionHead } from '../fx/SectionHead';

type LayerStatus = 'live' | 'forging' | 'planned';

interface Layer {
  name: string;
  jp: string;
  detail: string;
  status: LayerStatus;
}

const LAYERS: Layer[] = [
  {
    name: 'Burst-aware rate limits',
    jp: '流量',
    detail: 'Per-second or per-minute limits that let real users burst briefly without letting floods through.',
    status: 'live',
  },
  {
    name: 'Fixed quotas',
    jp: '定額',
    detail: 'Hourly or daily allowances that reset on the clock. Built for plans and usage tiers.',
    status: 'live',
  },
  {
    name: 'Outage behaviour',
    jp: '耐障',
    detail: 'Decide per policy whether to block or allow if a decision can’t be made. Your call, not ours.',
    status: 'live',
  },
  {
    name: 'Bot detection',
    jp: '機械',
    detail: 'Spot headless browsers, scrapers and automation tools before they reach your API.',
    status: 'forging',
  },
  {
    name: 'Client fingerprinting',
    jp: '指紋',
    detail: 'TLS and header fingerprints to tie rotating IPs back to a single actor.',
    status: 'planned',
  },
  {
    name: 'Behavioural anomalies',
    jp: '異常',
    detail: 'Baseline each key’s traffic shape and flag sudden deviations.',
    status: 'planned',
  },
  {
    name: 'IP reputation & geo-fencing',
    jp: '地域',
    detail: 'Block known-bad ranges, Tor exits and regions you never serve.',
    status: 'planned',
  },
  {
    name: 'Credential stuffing guard',
    jp: '認証',
    detail: 'Detect high-failure login bursts across accounts and lock the source out.',
    status: 'planned',
  },
];

const STATUS_LABEL: Record<LayerStatus, React.ReactNode> = {
  live: <span className="text-[#4edea3]">■ Enforcing</span>,
  forging: <span className="text-[#ff5a36]">◧ In progress</span>,
  planned: <span className="text-[#5f5a56]">□ Planned</span>,
};

export const DefenseLayers: React.FC = () => {
  const liveCount = LAYERS.filter(l => l.status === 'live').length;

  return (
    <section className="relative w-full py-24">
      <div className="max-w-site mx-auto px-4 sm:px-6 lg:px-8">
        <Reveal>
          <SectionHead
            index="01"
            label="Defense in depth"
            jp="多層"
            title={
              <>
                Rate limits are the first layer,
                <br className="hidden sm:block" /> not the last.
              </>
            }
            aside={
              <span className="font-mono text-[11px] text-[#77716c] uppercase tracking-[0.18em] pb-1">
                {liveCount}/{LAYERS.length} layers enforcing
              </span>
            }
          />
        </Reveal>

        <div className="mt-10 grid lg:grid-cols-[300px_minmax(0,1fr)] gap-10">
          {/* Emblem */}
          <Reveal className="hidden lg:block">
            <figure className="sticky top-24">
              <div className="relative aspect-[3/4] bg-black overflow-hidden chamfer reg-marks">
                <img
                  src="/media/threat-model.jpg"
                  alt="A giant crimson face looming over a small figure"
                  className="absolute inset-0 w-full h-full object-cover"
                  loading="lazy"
                />
                <div aria-hidden className="absolute inset-x-0 h-1/3 bg-gradient-to-b from-transparent via-[#ef233c]/10 to-transparent sweep-down" />
              </div>
              <figcaption className="mt-3 flex justify-between font-mono text-[10.5px] uppercase tracking-[0.16em] text-[#5f5a56]">
                <span>Fig. 1 — Threat model</span>
                <span>脅威</span>
              </figcaption>
            </figure>
          </Reveal>

          {/* Layer register: the wall in cross-section, outermost layer first */}
          <ol className="border-t border-white/[0.12]">
            {LAYERS.map((layer, idx) => {
              const shipped = layer.status === 'live';
              return (
                <Reveal as="li" key={layer.name} delay={idx * 50}>
                  <div
                    className={`group relative grid grid-cols-[44px_minmax(0,1fr)] sm:grid-cols-[56px_minmax(0,1fr)_150px] gap-x-4 gap-y-1 py-5 pl-2 pr-3 border-b border-white/[0.12] transition-colors hover:bg-white/[0.025] ${
                      shipped ? '' : 'hatch'
                    }`}
                  >
                    {/* Crimson bar marks shipped layers */}
                    <span
                      aria-hidden
                      className={`absolute left-0 top-0 bottom-0 w-[3px] ${shipped ? 'bg-[#ef233c]' : 'bg-transparent group-hover:bg-white/20'} transition-colors`}
                    />
                    <span className="font-mono text-sm text-[#5f5a56] tabular-nums pt-0.5">{String(idx + 1).padStart(2, '0')}</span>
                    <div>
                      <h3 className="flex items-baseline gap-3">
                        <span className={`text-lg font-semibold ${shipped ? 'text-[#f2efe9]' : 'text-[#a8a29e]'}`}>{layer.name}</span>
                        <span aria-hidden className="font-[family-name:var(--font-jp)] text-sm text-[#5f5a56] group-hover:text-[#ef233c] transition-colors">
                          {layer.jp}
                        </span>
                      </h3>
                      <p className="mt-1 text-[13px] leading-relaxed text-[#8f8a85] max-w-xl">{layer.detail}</p>
                    </div>
                    <span className="col-start-2 sm:col-start-auto sm:text-right font-mono text-[11px] uppercase tracking-[0.14em] pt-1">
                      {STATUS_LABEL[layer.status]}
                    </span>
                  </div>
                </Reveal>
              );
            })}
          </ol>
        </div>
      </div>
    </section>
  );
};
