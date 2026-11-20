import React from 'react';
import { PolicyProtection, SensitiveRouteCategory, SignalMode } from '../../types/policy';
import { ProtectionSettings } from '../../types/protection';
import {
  detectSensitiveCategory,
  formatGuard,
  SENSITIVE_CATEGORIES,
  SENSITIVE_CATEGORY_LABEL,
  SIGNAL_MODE_HINT,
  SIGNAL_MODE_LABEL,
} from '../../utils/protection';

interface SensitiveRouteFieldsProps {
  endpoint: string;
  value: PolicyProtection;
  onChange: (value: PolicyProtection) => void;
  /** Account settings: registry for auto-detect preview and default allowances, and the inherited mode. */
  settings: ProtectionSettings | null | undefined;
}

const AUTO = '__auto';
const INHERIT = '__inherit';

/**
 * "Sensitive route protection" block for the policy forms: category (auto / specific / none),
 * optional custom allowance, and mode (follow account / off / shadow / enforce).
 */
export const SensitiveRouteFields: React.FC<SensitiveRouteFieldsProps> = ({ endpoint, value, onChange, settings }) => {
  const registry = settings?.sensitiveRoutes;
  const detected = detectSensitiveCategory(endpoint, registry);
  const explicit = value.sensitiveCategory ?? null;
  const effective: Exclude<SensitiveRouteCategory, 'NONE'> | null =
    explicit === 'NONE' ? null : (explicit as Exclude<SensitiveRouteCategory, 'NONE'> | null) ?? detected;
  const defaults = registry?.find(r => r.category === effective);
  const policyMode = value.signalModes?.SENSITIVE_ROUTE_GUARD;
  const accountMode = settings?.effectiveModes?.SENSITIVE_ROUTE_GUARD;
  const modeInEffect: SignalMode | undefined = policyMode ?? accountMode;

  const set = (patch: Partial<PolicyProtection>) => onChange({ ...value, ...patch });

  const setCategory = (raw: string) => {
    set({ sensitiveCategory: raw === AUTO ? null : (raw as SensitiveRouteCategory) });
  };

  const setMode = (raw: string) => {
    const modes = { ...(value.signalModes ?? {}) };
    if (raw === INHERIT) {
      delete modes.SENSITIVE_ROUTE_GUARD;
    } else {
      modes.SENSITIVE_ROUTE_GUARD = raw as SignalMode;
    }
    set({ signalModes: modes });
  };

  const customGuard = Boolean(value.guard);

  return (
    <fieldset className="flex flex-col gap-3 border border-white/[0.1] p-4">
      <legend className="field-label px-1">Sensitive route protection</legend>
      <p className="text-[11px] text-[#8f8a85] -mt-1 leading-relaxed">
        Login, one-time code, sign-up, password reset, search and checkout routes get an extra limit per end user, on top
        of this policy.
      </p>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="flex flex-col gap-1.5">
          <label className="field-label" htmlFor="sensitive-category">Route kind</label>
          <select
            id="sensitive-category"
            value={explicit ?? AUTO}
            onChange={e => setCategory(e.target.value)}
            className="field text-xs"
          >
            <option value={AUTO}>
              Auto-detect ({detected ? SENSITIVE_CATEGORY_LABEL[detected] : 'not sensitive'})
            </option>
            {SENSITIVE_CATEGORIES.map(c => (
              <option key={c} value={c}>{SENSITIVE_CATEGORY_LABEL[c]}</option>
            ))}
            <option value="NONE">Not sensitive (opt out)</option>
          </select>
        </div>

        <div className="flex flex-col gap-1.5">
          <label className="field-label" htmlFor="sensitive-mode">Mode</label>
          <select
            id="sensitive-mode"
            value={policyMode ?? INHERIT}
            onChange={e => setMode(e.target.value)}
            disabled={!effective}
            className="field text-xs disabled:opacity-50"
          >
            <option value={INHERIT}>Follow account{accountMode ? ` (${SIGNAL_MODE_LABEL[accountMode]})` : ''}</option>
            <option value="OFF">Off</option>
            <option value="SHADOW">Shadow</option>
            <option value="ENFORCE">Enforce</option>
          </select>
        </div>
      </div>

      {effective ? (
        <>
          {modeInEffect && <p className="text-[11px] text-[#77716c]">{SIGNAL_MODE_LABEL[modeInEffect]}: {SIGNAL_MODE_HINT[modeInEffect]}</p>}
          <label className="flex items-center gap-2 text-xs text-[#c9c4bd] cursor-pointer w-fit">
            <input
              type="checkbox"
              checked={customGuard}
              onChange={e =>
                set({
                  guard: e.target.checked
                    ? { limit: defaults?.limit ?? 10, windowMs: defaults?.windowMs ?? 60000 }
                    : null,
                })
              }
              className="accent-[#ef233c]"
            />
            Custom allowance
            {!customGuard && defaults && (
              <span className="font-mono text-[#77716c]">(default {formatGuard(defaults.limit, defaults.windowMs)} per end user)</span>
            )}
          </label>
          {customGuard && value.guard && (
            <div className="grid grid-cols-2 gap-3">
              <div className="flex flex-col gap-1.5">
                <label className="field-label" htmlFor="guard-limit">Requests per end user</label>
                <input
                  id="guard-limit"
                  type="number"
                  min={1}
                  required
                  value={value.guard.limit}
                  onChange={e => set({ guard: { ...value.guard!, limit: Number(e.target.value) } })}
                  className="field font-mono"
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <label className="field-label" htmlFor="guard-window">Per (ms)</label>
                <input
                  id="guard-window"
                  type="number"
                  min={1}
                  required
                  value={value.guard.windowMs}
                  onChange={e => set({ guard: { ...value.guard!, windowMs: Number(e.target.value) } })}
                  className="field font-mono"
                />
              </div>
            </div>
          )}
        </>
      ) : (
        <p className="text-[11px] text-[#77716c]">
          {explicit === 'NONE' ? 'Opted out: no extra limit for this route.' : 'This endpoint is not recognised as sensitive. Pick a route kind to protect it anyway.'}
        </p>
      )}
    </fieldset>
  );
};
