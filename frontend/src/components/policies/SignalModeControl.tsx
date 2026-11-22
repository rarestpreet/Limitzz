import React from 'react';
import { SignalMode } from '../../types/policy';
import { SIGNAL_MODE_LABEL } from '../../utils/protection';

const MODES: SignalMode[] = ['OFF', 'SHADOW', 'ENFORCE'];

interface SignalModeControlProps {
  /** The account's own mode; null = follow the default. */
  value: SignalMode | null;
  /** Mode used when value is null (shown in the "Default" option). */
  fallback: SignalMode;
  fallbackLabel?: string;
  disabled?: boolean;
  ariaLabel: string;
  onChange: (mode: SignalMode | null) => void;
}

/** Segmented Default / Off / Shadow / Enforce control used for every protection signal. */
export const SignalModeControl: React.FC<SignalModeControlProps> = ({
  value,
  fallback,
  fallbackLabel = 'Default',
  disabled,
  ariaLabel,
  onChange,
}) => {
  const options: { value: SignalMode | null; label: string }[] = [
    { value: null, label: `${fallbackLabel} (${SIGNAL_MODE_LABEL[fallback]})` },
    ...MODES.map(m => ({ value: m, label: SIGNAL_MODE_LABEL[m] })),
  ];
  return (
    <div className="flex flex-wrap border-t border-l border-white/[0.12]" role="radiogroup" aria-label={ariaLabel}>
      {options.map(o => (
        <button
          key={o.label}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          disabled={disabled}
          onClick={() => value !== o.value && onChange(o.value)}
          className={`px-2.5 py-1.5 border-r border-b border-white/[0.12] font-mono text-[11px] transition-colors disabled:opacity-50 ${
            value === o.value
              ? 'bg-white/[0.08] text-[#f2efe9] shadow-[inset_0_-2px_0_0_#ef233c]'
              : 'text-[#8f8a85] hover:text-[#f2efe9]'
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
};
