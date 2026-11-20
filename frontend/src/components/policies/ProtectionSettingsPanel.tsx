import React, { useState } from 'react';
import { ChevronDown, ShieldAlert } from 'lucide-react';
import { SignalMode } from '../../types/policy';
import { ProtectionSettings } from '../../types/protection';
import {
  formatGuard,
  SENSITIVE_CATEGORY_LABEL,
  SIGNAL_MODE_HINT,
  SIGNAL_MODE_LABEL,
  SIGNAL_MODE_TONE,
} from '../../utils/protection';

interface ProtectionSettingsPanelProps {
  settings: ProtectionSettings | null;
  loading: boolean;
  saving: boolean;
  error: string | null;
  /** null = follow the global default */
  onChangeMode: (mode: SignalMode | null) => void;
  onRetry: () => void;
}

const MODES: SignalMode[] = ['OFF', 'SHADOW', 'ENFORCE'];

/**
 * Account-wide mode of the sensitive-route guard and the built-in registry of sensitive routes.
 * Policies without their own mode follow this setting.
 */
export const ProtectionSettingsPanel: React.FC<ProtectionSettingsPanelProps> = ({
  settings,
  loading,
  saving,
  error,
  onChangeMode,
  onRetry,
}) => {
  const [showRegistry, setShowRegistry] = useState(false);
  const accountMode = settings?.signalModes?.SENSITIVE_ROUTE_GUARD ?? null;
  const globalMode = settings?.globalDefaults?.SENSITIVE_ROUTE_GUARD ?? 'OFF';
  const effective = settings?.effectiveModes?.SENSITIVE_ROUTE_GUARD ?? globalMode;

  const options: { value: SignalMode | null; label: string }[] = [
    { value: null, label: `Default (${SIGNAL_MODE_LABEL[globalMode]})` },
    ...MODES.map(m => ({ value: m, label: SIGNAL_MODE_LABEL[m] })),
  ];

  return (
    <div className="panel">
      <div className="px-5 py-4 flex flex-col lg:flex-row lg:items-center gap-4 justify-between">
        <div className="flex items-start gap-3 min-w-0">
          <ShieldAlert className="w-4 h-4 mt-0.5 text-[#ef233c] shrink-0" />
          <div className="min-w-0">
            <p className="field-label !text-[#f2efe9]">Sensitive route protection</p>
            <p className="mt-1 text-xs text-[#8f8a85] max-w-2xl leading-relaxed">
              Login, one-time code, sign-up, password reset, search and checkout endpoints get a stricter extra limit per
              end user. This is the account-wide mode; a policy can set its own.
            </p>
          </div>
        </div>

        {loading && !settings ? (
          <span className="text-xs font-mono text-[#77716c]">Loading…</span>
        ) : error && !settings ? (
          <button onClick={onRetry} className="text-xs font-mono text-[#ff5a36] underline underline-offset-2">
            Could not load protection settings. Retry
          </button>
        ) : (
          <div className="flex flex-col items-start lg:items-end gap-2">
            <div className="flex border-t border-l border-white/[0.12]" role="radiogroup" aria-label="Account-wide sensitive route mode">
              {options.map(o => (
                <button
                  key={o.label}
                  role="radio"
                  aria-checked={accountMode === o.value}
                  disabled={saving}
                  onClick={() => accountMode !== o.value && onChangeMode(o.value)}
                  className={`px-2.5 py-1.5 border-r border-b border-white/[0.12] font-mono text-[11px] transition-colors disabled:opacity-50 ${
                    accountMode === o.value
                      ? 'bg-white/[0.08] text-[#f2efe9] shadow-[inset_0_-2px_0_0_#ef233c]'
                      : 'text-[#8f8a85] hover:text-[#f2efe9]'
                  }`}
                >
                  {o.label}
                </button>
              ))}
            </div>
            <p className="text-[11px] text-[#8f8a85]">
              In effect: <span className={`font-mono font-semibold ${SIGNAL_MODE_TONE[effective]}`}>{SIGNAL_MODE_LABEL[effective]}</span>
              <span className="text-[#77716c]"> · {SIGNAL_MODE_HINT[effective]}</span>
            </p>
            {error && <p className="text-[11px] text-[#ff5a36]">{error}</p>}
          </div>
        )}
      </div>

      {settings && settings.sensitiveRoutes.length > 0 && (
        <div className="border-t border-white/[0.1]">
          <button
            onClick={() => setShowRegistry(v => !v)}
            aria-expanded={showRegistry}
            className="w-full px-5 py-2.5 flex items-center justify-between text-[11px] font-mono text-[#8f8a85] hover:text-[#f2efe9]"
          >
            <span>Built-in sensitive routes and default allowance per end user</span>
            <ChevronDown className={`w-3.5 h-3.5 transition-transform ${showRegistry ? 'rotate-180' : ''}`} />
          </button>
          {showRegistry && (
            <div className="overflow-x-auto px-5 pb-4">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="field-label border-b border-white/[0.1]">
                    <th className="py-2 pr-4 font-normal">Route kind</th>
                    <th className="py-2 pr-4 font-normal">Allowance</th>
                    <th className="py-2 font-normal">Detected from endpoints like</th>
                  </tr>
                </thead>
                <tbody>
                  {settings.sensitiveRoutes.map(r => (
                    <tr key={r.category} className="border-b border-white/[0.06] last:border-b-0">
                      <td className="py-2 pr-4 text-[#f2efe9]">{SENSITIVE_CATEGORY_LABEL[r.category]}</td>
                      <td className="py-2 pr-4 font-mono text-[#e5e1e4] whitespace-nowrap">{formatGuard(r.limit, r.windowMs)}</td>
                      <td className="py-2 font-mono text-[11px] text-[#77716c] break-all">{r.patterns.join('  ')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
