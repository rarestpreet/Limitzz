import React, { useState } from 'react';
import { ChevronDown, Fingerprint, ShieldAlert } from 'lucide-react';
import { PolicyTemplate, SignalMode, SignalName } from '../../types/policy';
import { AutoCreateSettings } from './AutoCreateSettings';
import { ProtectionSettings } from '../../types/protection';
import {
  DETECTOR_SIGNALS,
  formatGuard,
  SENSITIVE_CATEGORY_LABEL,
  SIGNAL_MODE_HINT,
  SIGNAL_MODE_LABEL,
  SIGNAL_MODE_TONE,
} from '../../utils/protection';
import { SignalModeControl } from './SignalModeControl';

interface ProtectionSettingsPanelProps {
  settings: ProtectionSettings | null;
  loading: boolean;
  saving: boolean;
  error: string | null;
  /** mode null = follow the global default */
  onChangeMode: (signal: SignalName, mode: SignalMode | null) => void;
  onChangeDeviceSignals: (enabled: boolean) => void;
  onChangeAutoCreate: (enabled: boolean, template: PolicyTemplate | null) => void;
  onRetry: () => void;
}

/**
 * Account-wide protection: the sensitive-route guard, the adaptive detectors, the device-signals opt-in, and
 * the built-in registry of sensitive routes. Policies without their own mode follow these settings.
 */
export const ProtectionSettingsPanel: React.FC<ProtectionSettingsPanelProps> = ({
  settings,
  loading,
  saving,
  error,
  onChangeMode,
  onChangeDeviceSignals,
  onChangeAutoCreate,
  onRetry,
}) => {
  const [showRegistry, setShowRegistry] = useState(false);
  const [showDetectors, setShowDetectors] = useState(false);
  const modeOf = (signal: SignalName) => {
    const global = settings?.globalDefaults?.[signal] ?? 'OFF';
    return {
      account: settings?.signalModes?.[signal] ?? null,
      global,
      effective: settings?.effectiveModes?.[signal] ?? global,
    };
  };
  const guard = modeOf('SENSITIVE_ROUTE_GUARD');
  const enforcedDetectors = DETECTOR_SIGNALS.filter(d => modeOf(d.signal).effective === 'ENFORCE').length;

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
            <SignalModeControl
              value={guard.account}
              fallback={guard.global}
              disabled={saving}
              ariaLabel="Account-wide sensitive route mode"
              onChange={mode => onChangeMode('SENSITIVE_ROUTE_GUARD', mode)}
            />
            <p className="text-[11px] text-[#8f8a85]">
              In effect: <span className={`font-mono font-semibold ${SIGNAL_MODE_TONE[guard.effective]}`}>{SIGNAL_MODE_LABEL[guard.effective]}</span>
              <span className="text-[#77716c]"> · {SIGNAL_MODE_HINT[guard.effective]}</span>
            </p>
            {error && <p className="text-[11px] text-[#ff5a36]">{error}</p>}
          </div>
        )}
      </div>

      {settings && (
        <div className="border-t border-white/[0.1]">
          <button
            onClick={() => setShowDetectors(v => !v)}
            aria-expanded={showDetectors}
            className="w-full px-5 py-2.5 flex items-center justify-between text-[11px] font-mono text-[#8f8a85] hover:text-[#f2efe9]"
          >
            <span>
              Adaptive detectors, device signals and policy auto-creation
              <span className="text-[#77716c]"> · {enforcedDetectors} of {DETECTOR_SIGNALS.length} enforced</span>
            </span>
            <ChevronDown className={`w-3.5 h-3.5 transition-transform ${showDetectors ? 'rotate-180' : ''}`} />
          </button>
          {showDetectors && (
            <div className="px-5 pb-4 flex flex-col">
              <p className="text-[11px] text-[#77716c] leading-relaxed max-w-3xl pb-3">
                Detectors start in Shadow: they record bans and red zones without changing any answer. Switching one to
                Enforce applies what it has already recorded. Allow overrides always win.
              </p>
              {DETECTOR_SIGNALS.map(d => {
                const m = modeOf(d.signal);
                return (
                  <div
                    key={d.signal}
                    className="py-3 border-t border-white/[0.06] grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_auto] gap-2 items-center"
                  >
                    <div className="min-w-0">
                      <p className="text-xs text-[#f2efe9]">
                        {d.label}
                        <span className={`ml-2 font-mono text-[11px] ${SIGNAL_MODE_TONE[m.effective]}`}>{SIGNAL_MODE_LABEL[m.effective]}</span>
                      </p>
                      <p className="text-[11px] text-[#77716c] leading-snug">{d.hint}</p>
                    </div>
                    <SignalModeControl
                      value={m.account}
                      fallback={m.global}
                      disabled={saving}
                      ariaLabel={`${d.label} mode`}
                      onChange={mode => onChangeMode(d.signal, mode)}
                    />
                  </div>
                );
              })}
              <div className="py-3 border-t border-white/[0.06] grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_auto] gap-2 items-center">
                <div className="min-w-0 flex gap-2">
                  <Fingerprint className="w-3.5 h-3.5 mt-0.5 text-[#8f8a85] shrink-0" />
                  <div>
                    <p className="text-xs text-[#f2efe9]">Device signals</p>
                    <p className="text-[11px] text-[#77716c] leading-snug max-w-3xl">
                      Accept <span className="font-mono">deviceFingerprint</span> in /v1/check and allow Device overrides. Turn
                      this on only if you have your users’ consent or another lawful basis for collecting a device summary.
                      Collect it with the <span className="font-mono text-[#c9c4bd]">@limitzz/device-signals</span> browser
                      package. Summaries are hints: identical devices share them and clients can send any value.
                    </p>
                  </div>
                </div>
                <label className="flex items-center gap-2 text-xs text-[#c9c4bd] cursor-pointer w-fit">
                  <input
                    type="checkbox"
                    role="switch"
                    checked={Boolean(settings.deviceSignals)}
                    disabled={saving}
                    onChange={e => onChangeDeviceSignals(e.target.checked)}
                    className="accent-[#ef233c]"
                  />
                  {settings.deviceSignals ? 'On' : 'Off'}
                </label>
              </div>
              <AutoCreateSettings settings={settings} saving={saving} onSave={onChangeAutoCreate} />
            </div>
          )}
        </div>
      )}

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
