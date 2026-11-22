import React, { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { PolicyProtection, SignalMode } from '../../types/policy';
import { ProtectionSettings } from '../../types/protection';
import { DETECTOR_SIGNALS, SIGNAL_MODE_LABEL } from '../../utils/protection';

interface AdvancedProtectionFieldsProps {
  value: PolicyProtection;
  onChange: (value: PolicyProtection) => void;
  settings: ProtectionSettings | null | undefined;
}

const INHERIT = '__inherit';

/** Per-policy modes of the adaptive detectors, collapsed by default ("Follow account" unless set). */
export const AdvancedProtectionFields: React.FC<AdvancedProtectionFieldsProps> = ({ value, onChange, settings }) => {
  const overridden = DETECTOR_SIGNALS.filter(d => value.signalModes?.[d.signal]).length;
  const [open, setOpen] = useState(overridden > 0);

  const setMode = (signal: (typeof DETECTOR_SIGNALS)[number]['signal'], raw: string) => {
    const modes = { ...(value.signalModes ?? {}) };
    if (raw === INHERIT) {
      delete modes[signal];
    } else {
      modes[signal] = raw as SignalMode;
    }
    onChange({ ...value, signalModes: modes });
  };

  return (
    <fieldset className="border border-white/[0.1]">
      <button
        type="button"
        onClick={() => setOpen(v => !v)}
        aria-expanded={open}
        className="w-full px-4 py-3 flex items-center justify-between text-left"
      >
        <span className="field-label">
          Advanced protection
          <span className="ml-2 normal-case tracking-normal font-sans text-[11px] text-[#77716c]">
            {overridden > 0 ? `${overridden} set for this policy` : 'follows the account'}
          </span>
        </span>
        <ChevronDown className={`w-3.5 h-3.5 text-[#8f8a85] transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div className="px-4 pb-4 flex flex-col gap-3">
          {DETECTOR_SIGNALS.map(d => {
            const accountMode = settings?.effectiveModes?.[d.signal];
            const id = `detector-${d.signal}`;
            return (
              <div key={d.signal} className="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_11rem] gap-2 items-start">
                <div className="min-w-0">
                  <label htmlFor={id} className="text-xs text-[#f2efe9]">{d.label}</label>
                  <p className="text-[11px] text-[#77716c] leading-snug">{d.hint}</p>
                </div>
                <select
                  id={id}
                  value={value.signalModes?.[d.signal] ?? INHERIT}
                  onChange={e => setMode(d.signal, e.target.value)}
                  className="field text-xs"
                >
                  <option value={INHERIT}>Follow account{accountMode ? ` (${SIGNAL_MODE_LABEL[accountMode]})` : ''}</option>
                  <option value="OFF">Off</option>
                  <option value="SHADOW">Shadow</option>
                  <option value="ENFORCE">Enforce</option>
                </select>
              </div>
            );
          })}
        </div>
      )}
    </fieldset>
  );
};
