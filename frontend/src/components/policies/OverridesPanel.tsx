import React, { useCallback, useEffect, useState } from 'react';
import { AlertCircle, Ban, CheckCircle2, Plus, RotateCw, X } from 'lucide-react';
import { createOverride, fetchOverrides, revokeOverride } from '../../api/firewall';
import { fetchApiKeys } from '../../api/apiKeys';
import { ApiKey } from '../../types/apiKey';
import { OverrideDimension, OverrideType, TrafficOverride } from '../../types/firewall';
import { PageResponse } from '../../types/pagination';
import { Pagination } from '../ui/Pagination';
import { EXPIRY_PRESETS, expiryToIso, formatWhen, OVERRIDE_DIMENSION_LABEL } from '../../utils/firewallFormat';

interface OverridesPanelProps {
  /** Device overrides apply only when the account accepts device signals. */
  deviceSignals: boolean;
}

const VALUE_HINT: Record<OverrideDimension, string> = {
  IP: '203.0.113.7 or 203.0.113.0/24',
  USER_ID: 'the userId you send in /v1/check',
  API_KEY: '',
  DEVICE: 'ds1.<64 hex characters>',
};

/** Allow / deny overrides: active list or full history, create form and revoke (I4). */
export const OverridesPanel: React.FC<OverridesPanelProps> = ({ deviceSignals }) => {
  const [data, setData] = useState<PageResponse<TrafficOverride> | null>(null);
  const [page, setPage] = useState(0);
  const [size, setSize] = useState(5);
  const [history, setHistory] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [confirming, setConfirming] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setData(await fetchOverrides({ includeInactive: history, page, size }));
    } catch (err: any) {
      setError(err.message || 'Failed to load overrides');
    } finally {
      setLoading(false);
    }
  }, [history, page, size]);

  useEffect(() => {
    load();
  }, [load]);

  const revoke = async (id: string) => {
    setConfirming(null);
    try {
      await revokeOverride(id);
      load();
    } catch (err: any) {
      setError(err.message || 'Failed to revoke the override');
    }
  };

  const rows = data?.content ?? [];

  return (
    <div className="flex flex-col">
      <div className="px-5 py-3 flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.1]">
        <p className="text-[11px] text-[#77716c] max-w-2xl leading-relaxed">
          Block or always allow an end user, user id, API key or device. Block wins over allow; “always allow” skips
          policy limits and detectors but still counts toward your plan. Changes apply within seconds; revoked overrides
          stay in the history.
        </p>
        <div className="flex items-center gap-3">
          <label className="flex items-center gap-2 text-[11px] font-mono text-[#8f8a85] cursor-pointer">
            <input
              type="checkbox"
              checked={history}
              onChange={e => {
                setHistory(e.target.checked);
                setPage(0);
              }}
              className="accent-[#ef233c]"
            />
            Show revoked and expired
          </label>
          <button onClick={() => setFormOpen(v => !v)} className="inline-flex items-center gap-1.5 px-2.5 py-1.5 border border-white/[0.14] text-xs text-[#f2efe9] hover:border-[#ef233c]">
            {formOpen ? <X className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
            {formOpen ? 'Close' : 'New override'}
          </button>
        </div>
      </div>

      {formOpen && (
        <OverrideForm
          deviceSignals={deviceSignals}
          onCreated={() => {
            setFormOpen(false);
            setPage(0);
            load();
          }}
        />
      )}

      {error && (
        <div className="m-5 p-3 border-l-2 border-[#f43f5e] bg-[#93000a]/15 text-xs text-[#ffdad6] flex items-center gap-2" role="alert">
          <AlertCircle className="w-4 h-4 text-[#f43f5e] shrink-0" />
          <span className="flex-1">{error}</span>
          <button onClick={load} className="inline-flex items-center gap-1 text-[#ffdad6] underline underline-offset-2">
            <RotateCw className="w-3 h-3" /> Retry
          </button>
        </div>
      )}

      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs border-collapse min-w-[760px]">
          <thead>
            <tr className="field-label border-b border-white/[0.1]">
              <th className="px-5 py-2 font-normal">Type</th>
              <th className="py-2 pr-4 font-normal">Matches</th>
              <th className="py-2 pr-4 font-normal">Value</th>
              <th className="py-2 pr-4 font-normal">Reason</th>
              <th className="py-2 pr-4 font-normal">Expires</th>
              <th className="py-2 pr-4 font-normal">Created by</th>
              <th className="py-2 pr-5 font-normal text-right">{history ? 'Status' : ''}</th>
            </tr>
          </thead>
          <tbody>
            {loading && rows.length === 0 ? (
              <tr><td colSpan={7} className="px-5 py-6 text-[#77716c] font-mono">Loading…</td></tr>
            ) : rows.length === 0 ? (
              <tr><td colSpan={7} className="px-5 py-6 text-[#8f8a85]">{history ? 'No overrides yet.' : 'No active overrides.'}</td></tr>
            ) : (
              rows.map(o => (
                <tr key={o.id} className="border-b border-white/[0.06] last:border-b-0 align-top">
                  <td className="px-5 py-2.5">
                    <span className={`stamp inline-flex items-center gap-1 ${o.type === 'DENY' ? 'text-[#f43f5e]' : 'text-[#4edea3]'}`}>
                      {o.type === 'DENY' ? <Ban className="w-3 h-3" /> : <CheckCircle2 className="w-3 h-3" />}
                      {o.type === 'DENY' ? 'Block' : 'Always allow'}
                    </span>
                  </td>
                  <td className="py-2.5 pr-4 text-[#c9c4bd] whitespace-nowrap">{OVERRIDE_DIMENSION_LABEL[o.dimension]}</td>
                  <td className="py-2.5 pr-4 font-mono text-[#f2efe9] break-all max-w-[16rem]">{o.value}</td>
                  <td className="py-2.5 pr-4 text-[#8f8a85] max-w-[14rem]">{o.reason || '-'}</td>
                  <td className="py-2.5 pr-4 font-mono text-[#8f8a85] whitespace-nowrap">{o.expiresAt ? formatWhen(o.expiresAt) : 'Never'}</td>
                  <td className="py-2.5 pr-4 text-[#8f8a85] break-all">{o.createdBy}</td>
                  <td className="py-2.5 pr-5 text-right whitespace-nowrap">
                    {o.revokedAt ? (
                      <span className="text-[11px] text-[#77716c]">Revoked {formatWhen(o.revokedAt)} by {o.revokedBy}</span>
                    ) : !o.active ? (
                      <span className="text-[11px] text-[#77716c]">Expired</span>
                    ) : confirming === o.id ? (
                      <span className="inline-flex items-center gap-2">
                        <span className="text-[11px] text-[#8f8a85]">Revoke?</span>
                        <button onClick={() => revoke(o.id)} className="text-[11px] font-mono text-[#f43f5e] underline underline-offset-2">Yes</button>
                        <button onClick={() => setConfirming(null)} className="text-[11px] font-mono text-[#8f8a85]">No</button>
                      </span>
                    ) : (
                      <button onClick={() => setConfirming(o.id)} className="text-[11px] font-mono text-[#8f8a85] hover:text-[#f43f5e]">
                        Revoke
                      </button>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {data && data.totalElements > 0 && (
        <Pagination
          page={page}
          size={size}
          totalPages={data.totalPages}
          totalElements={data.totalElements}
          onPageChange={setPage}
          onSizeChange={s => {
            setSize(s);
            setPage(0);
          }}
          disabled={loading}
        />
      )}
    </div>
  );
};

const OverrideForm: React.FC<{ deviceSignals: boolean; onCreated: () => void }> = ({ deviceSignals, onCreated }) => {
  const [type, setType] = useState<OverrideType>('DENY');
  const [dimension, setDimension] = useState<OverrideDimension>('IP');
  const [value, setValue] = useState('');
  const [reason, setReason] = useState('');
  const [expiry, setExpiry] = useState<number | null | 'custom'>(EXPIRY_PRESETS[1].ms);
  const [customExpiry, setCustomExpiry] = useState('');
  const [keys, setKeys] = useState<ApiKey[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (dimension !== 'API_KEY' || keys.length > 0) return;
    fetchApiKeys({ size: 100 })
      .then(page => setKeys(page.content))
      .catch(() => setKeys([]));
  }, [dimension, keys.length]);

  const dimensions: OverrideDimension[] = deviceSignals ? ['IP', 'USER_ID', 'API_KEY', 'DEVICE'] : ['IP', 'USER_ID', 'API_KEY'];

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await createOverride({
        type,
        dimension,
        value: value.trim(),
        reason: reason.trim() || undefined,
        expiresAt: expiryToIso(expiry, customExpiry),
      });
      onCreated();
    } catch (err: any) {
      setError(err.message || 'Failed to create the override');
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={submit} className="px-5 py-4 border-b border-white/[0.1] grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3 bg-white/[0.02]">
      <div className="flex flex-col gap-1.5">
        <span className="field-label">Action</span>
        <div className="grid grid-cols-2 gap-2">
          {(['DENY', 'ALLOW'] as OverrideType[]).map(t => (
            <label key={t} className={`px-3 py-2 border text-xs cursor-pointer ${type === t ? 'border-[#ef233c] text-[#f2efe9]' : 'border-white/[0.12] text-[#8f8a85]'}`}>
              <input type="radio" name="override-type" checked={type === t} onChange={() => setType(t)} className="sr-only" />
              {t === 'DENY' ? 'Block' : 'Always allow'}
            </label>
          ))}
        </div>
      </div>
      <div className="flex flex-col gap-1.5">
        <label className="field-label" htmlFor="override-dimension">What to match</label>
        <select
          id="override-dimension"
          value={dimension}
          onChange={e => {
            setDimension(e.target.value as OverrideDimension);
            setValue('');
          }}
          className="field text-xs"
        >
          {dimensions.map(d => (
            <option key={d} value={d}>{OVERRIDE_DIMENSION_LABEL[d]}</option>
          ))}
        </select>
        {!deviceSignals && <span className="text-[11px] text-[#77716c]">Device matching needs device signals switched on.</span>}
      </div>
      <div className="flex flex-col gap-1.5">
        <label className="field-label" htmlFor="override-value">Value</label>
        {dimension === 'API_KEY' ? (
          <select id="override-value" required value={value} onChange={e => setValue(e.target.value)} className="field text-xs font-mono">
            <option value="">Choose a key</option>
            {keys.map(k => {
              const prefix = k.keyPrefix ?? k.prefix ?? '';
              return (
                <option key={k.id} value={prefix}>
                  {k.name} ({prefix})
                </option>
              );
            })}
          </select>
        ) : (
          <input
            id="override-value"
            required
            value={value}
            onChange={e => setValue(e.target.value)}
            placeholder={VALUE_HINT[dimension]}
            className="field text-xs font-mono"
          />
        )}
      </div>
      <div className="flex flex-col gap-1.5 md:col-span-2 xl:col-span-1">
        <label className="field-label" htmlFor="override-reason">Reason</label>
        <input id="override-reason" maxLength={500} value={reason} onChange={e => setReason(e.target.value)} placeholder="Why (kept in the history)" className="field text-xs" />
      </div>
      <div className="flex flex-col gap-1.5">
        <label className="field-label" htmlFor="override-expiry">Expires</label>
        <select
          id="override-expiry"
          value={expiry === null ? 'never' : String(expiry)}
          onChange={e => {
            const raw = e.target.value;
            setExpiry(raw === 'never' ? null : raw === 'custom' ? 'custom' : Number(raw));
          }}
          className="field text-xs"
        >
          {EXPIRY_PRESETS.map(p => (
            <option key={p.label} value={p.ms === null ? 'never' : String(p.ms)}>In {p.label.toLowerCase()}</option>
          ))}
          <option value="custom">Custom date</option>
        </select>
        {expiry === 'custom' && (
          <input type="datetime-local" required value={customExpiry} onChange={e => setCustomExpiry(e.target.value)} className="field text-xs font-mono" />
        )}
      </div>
      <div className="flex flex-col justify-end gap-1.5">
        {error && <p className="text-[11px] text-[#ff5a36]">{error}</p>}
        <button type="submit" disabled={saving} className="px-3 py-2 bg-[#ef233c] text-white text-xs font-semibold disabled:opacity-50">
          {saving ? 'Saving…' : type === 'DENY' ? 'Block' : 'Always allow'}
        </button>
      </div>
    </form>
  );
};
