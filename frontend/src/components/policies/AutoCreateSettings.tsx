import React, { useEffect, useState } from 'react';
import { Wand2 } from 'lucide-react';
import { FailMode, PolicyTemplate } from '../../types/policy';
import { ProtectionSettings } from '../../types/protection';

interface AutoCreateSettingsProps {
  settings: ProtectionSettings;
  saving: boolean;
  /** template null = use the server default */
  onSave: (enabled: boolean, template: PolicyTemplate | null) => void;
}

type KeyBy = 'IP' | 'USER_ID';

interface Draft {
  kind: 'TOKEN_BUCKET' | 'ANCHORED_WINDOW';
  limit: number;
  perSeconds: number;
  keyBy: KeyBy;
  failMode: FailMode;
}

function toDraft(t: PolicyTemplate | null | undefined): Draft {
  if (!t) return { kind: 'TOKEN_BUCKET', limit: 60, perSeconds: 60, keyBy: 'IP', failMode: 'FAIL_OPEN' };
  const keyBy: KeyBy = (t.keyStrategy?.type === 'USER_ID' || t.keyStrategy?.type === 'USER') ? 'USER_ID' : 'IP';
  if (t.algorithmType === 'ANCHORED_WINDOW' && 'limit' in t.algorithmConfig) {
    return { kind: 'ANCHORED_WINDOW', limit: t.algorithmConfig.limit, perSeconds: Math.round(t.algorithmConfig.windowMs / 1000), keyBy, failMode: t.failMode };
  }
  if ('capacity' in t.algorithmConfig) {
    const c = t.algorithmConfig;
    const perSeconds = Math.max(1, Math.round((c.capacity / Math.max(1, c.refillRate)) * (c.refillIntervalMs / 1000)));
    return { kind: 'TOKEN_BUCKET', limit: c.capacity, perSeconds, keyBy, failMode: t.failMode };
  }
  return toDraft(null);
}

/** Token bucket refilling to `limit` over `perSeconds`; fixed window of `limit` per `perSeconds`. */
function fromDraft(d: Draft): PolicyTemplate {
  const keyStrategy = { type: d.keyBy };
  if (d.kind === 'ANCHORED_WINDOW') {
    return { algorithmType: 'ANCHORED_WINDOW', algorithmConfig: { limit: d.limit, windowMs: d.perSeconds * 1000 }, keyStrategy, failMode: d.failMode };
  }
  const intervalMs = Math.max(1, Math.round((d.perSeconds * 1000) / d.limit));
  return {
    algorithmType: 'TOKEN_BUCKET',
    algorithmConfig: { capacity: d.limit, refillRate: 1, refillIntervalMs: intervalMs, ttlMs: Math.max(60_000, d.perSeconds * 2000) },
    keyStrategy,
    failMode: d.failMode,
  };
}

/**
 * Account switch for createIfNotExist and the template new policies get when the check sends none
 * (roadmap 4.3). Auto-created policies are marked in the policy list so they can be reviewed.
 */
export const AutoCreateSettings: React.FC<AutoCreateSettingsProps> = ({ settings, saving, onSave }) => {
  const custom = Boolean(settings.defaultPolicyTemplate);
  const [useCustom, setUseCustom] = useState(custom);
  const [draft, setDraft] = useState<Draft>(() => toDraft(settings.defaultPolicyTemplate ?? settings.serverDefaultPolicyTemplate));

  useEffect(() => {
    setUseCustom(Boolean(settings.defaultPolicyTemplate));
    setDraft(toDraft(settings.defaultPolicyTemplate ?? settings.serverDefaultPolicyTemplate));
  }, [settings.defaultPolicyTemplate, settings.serverDefaultPolicyTemplate]);

  const enabled = Boolean(settings.autoCreatePolicies);
  const valid = draft.limit >= 1 && draft.perSeconds >= 1;
  const set = (patch: Partial<Draft>) => setDraft(d => ({ ...d, ...patch }));

  return (
    <div className="py-3 border-t border-white/[0.06] flex flex-col gap-3">
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_auto] gap-2 items-center">
        <div className="min-w-0 flex gap-2">
          <Wand2 className="w-3.5 h-3.5 mt-0.5 text-[#8f8a85] shrink-0" />
          <div>
            <p className="text-xs text-[#f2efe9]">Create missing policies from checks</p>
            <p className="text-[11px] text-[#77716c] leading-snug max-w-3xl">
              When a check sends <span className="font-mono">createIfNotExist</span> with a key that has the Manage permission,
              a missing policy is created with the template below and the request is decided under it. An existing policy
              is never changed, and a deactivated one is never recreated. Send route templates such as
              <span className="font-mono"> /orders/{'{id}'}</span> as the endpoint, not raw paths.
            </p>
          </div>
        </div>
        <label className="flex items-center gap-2 text-xs text-[#c9c4bd] cursor-pointer w-fit">
          <input
            type="checkbox"
            role="switch"
            checked={enabled}
            disabled={saving}
            onChange={e => onSave(e.target.checked, useCustom ? fromDraft(draft) : null)}
            className="accent-[#ef233c]"
          />
          {enabled ? 'On' : 'Off'}
        </label>
      </div>

      {enabled && (
        <div className="ml-5 flex flex-col gap-2">
          <label className="flex items-center gap-2 text-[11px] text-[#c9c4bd] cursor-pointer w-fit">
            <input type="checkbox" checked={useCustom} onChange={e => setUseCustom(e.target.checked)} className="accent-[#ef233c]" />
            Use my own template (otherwise 60 per minute per IP, let requests through on outages)
          </label>
          {useCustom && (
            <div className="grid grid-cols-2 md:grid-cols-5 gap-2 items-end">
              <label className="flex flex-col gap-1 text-[11px] text-[#8f8a85]">
                Limit type
                <select value={draft.kind} onChange={e => set({ kind: e.target.value as Draft['kind'] })} className="field text-xs">
                  <option value="TOKEN_BUCKET">Rate + burst</option>
                  <option value="ANCHORED_WINDOW">Fixed window</option>
                </select>
              </label>
              <label className="flex flex-col gap-1 text-[11px] text-[#8f8a85]">
                Requests
                <input type="number" min={1} value={draft.limit} onChange={e => set({ limit: Number(e.target.value) })} className="field text-xs font-mono" />
              </label>
              <label className="flex flex-col gap-1 text-[11px] text-[#8f8a85]">
                Per (seconds)
                <input type="number" min={1} value={draft.perSeconds} onChange={e => set({ perSeconds: Number(e.target.value) })} className="field text-xs font-mono" />
              </label>
              <label className="flex flex-col gap-1 text-[11px] text-[#8f8a85]">
                Counted per
                <select value={draft.keyBy} onChange={e => set({ keyBy: e.target.value as KeyBy })} className="field text-xs">
                  <option value="IP">End-user IP</option>
                  <option value="USER_ID">User id</option>
                </select>
              </label>
              <label className="flex flex-col gap-1 text-[11px] text-[#8f8a85]">
                On outage
                <select value={draft.failMode} onChange={e => set({ failMode: e.target.value as FailMode })} className="field text-xs">
                  <option value="FAIL_OPEN">Let through</option>
                  <option value="FAIL_CLOSED">Reject</option>
                </select>
              </label>
            </div>
          )}
          <div>
            <button
              type="button"
              disabled={saving || (useCustom && !valid)}
              onClick={() => onSave(true, useCustom ? fromDraft(draft) : null)}
              className="px-3 py-1.5 border border-white/[0.14] text-xs text-[#f2efe9] hover:border-[#ef233c] disabled:opacity-50"
            >
              {saving ? 'Saving…' : 'Save template'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
