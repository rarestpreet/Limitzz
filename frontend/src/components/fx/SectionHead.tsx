import React from 'react';

interface SectionHeadProps {
  index: string;
  label: string;
  title: React.ReactNode;
  jp?: string;
  aside?: React.ReactNode;
}

/** Numbered, left-aligned section header with a hairline rule — the spec-sheet frame every section shares. */
export const SectionHead: React.FC<SectionHeadProps> = ({ index, label, title, jp, aside }) => (
  <header className="grid grid-cols-1 md:grid-cols-[120px_1fr_auto] gap-x-6 gap-y-3 items-end border-b border-white/[0.12] pb-5">
    <div className="font-mono text-[11px] leading-tight text-[#77716c] uppercase tracking-[0.18em]">
      <span className="inline md:block text-[#ef233c] text-sm tracking-normal mr-2 md:mr-0">§{index}</span>
      {label}
    </div>
    <h2 className="font-[family-name:var(--font-display)] uppercase text-3xl sm:text-[2.75rem] leading-[0.95] font-bold tracking-tight text-[#f2efe9]">
      {title}
    </h2>
    <div className="hidden md:flex items-end gap-6">
      {aside}
      {jp && (
        <span aria-hidden className="font-[family-name:var(--font-jp)] font-black text-4xl leading-none text-[#ef233c]">
          {jp}
        </span>
      )}
    </div>
  </header>
);
