import React, { useCallback, useEffect, useState } from 'react';
import { AlertCircle, Pin, RotateCw, X } from 'lucide-react';
import { clearRedZone, fetchRedZoneHistory, fetchRedZones, pinRedZone } from '../../api/firewall';
import { RedZone, RedZoneDimension, RedZoneEvent, RedZoneLevel } from '../../types/firewall';
import { PageResponse } from '../../types/pagination';
import { Pagination } from '../ui/Pagination';
import {
  EXPIRY_PRESETS,
  expiryToIso,
  formatWhen,
  OVERRIDE_DIMENSION_LABEL,
  ZONE_ACTION_LABEL,
  ZONE_LEVEL_LABEL,
  ZONE_LEVEL_TONE,
} from '../../utils/firewallFormat';
import { describeReason } from '../../utils/protection';

const LEVELS: RedZoneLevel[] = ['WATCH', 'ELEVATED', 'CRITICAL'];

/** Readable names for red zone finding codes (detector findings and operator actions). */
const FINDING_LABEL: Record<string, string> = {
  TEMPORARY_BAN: 'Ignored 429s (banned)',
  CREDENTIAL_STUFFING: 'Credential stuffing',
  CREDENTIAL_STUFFING_PARTIAL: 'Failing logins (early sign)',
  ENUMERATION_SEQUENTIAL: 'Walking IDs',
  ENUMERATION_SCAN: 'Scanning paths',
  ENUMERATION_NOT_FOUND: 'Mostly 404s',
  ENUMERATION_PARTIAL: 'Walking IDs (early sign)',
  OPERATOR_PIN: 'Pinned by an operator',
  OPERATOR_CLEAR: 'Cleared by an operator',
};

const findingLabel = (code: string) => FINDING_LABEL[code] ?? code;

/** Red zones (A7): active zones with any ban, pin and clear actions, and the history of changes. */
export const RedZonesPanel: React.FC = () => {
  const [tab, setTab] = useState<'active' | 'history'>('active');
  const [zones, setZones] = useState<RedZone[]>([]);
  const [historyData, setHistoryData] = useState<PageResponse<RedZoneEvent> | null>(null);
  const [page, setPage] = useState(0);
  const [size, setSize] = useState(10);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pinTarget, setPinTarget] = useState<{ dimension: RedZoneDimension; value: string } | null | 'new'>(null);
  const [clearing, setClearing] = useState<RedZone | null>(null);
  const [clearNote, setClearNote] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      if (tab === 'active') {
        setZones(await fetchRedZones(200));
      } else {
        setHistoryData(await fetchRedZoneHistory({ page, size, sort: 'createdAt,desc' }));
      }
    } catch (err: any) {
      setError(err.message || 'Failed to load red zones');
    } finally {
      setLoading(false);
    }
  }, [tab, page, size]);

  useEffect(() => {
    load();
  }, [load]);

  const confirmClear = async () => {
    if (!clearing) return;
    try {
      await clearRedZone(clearing.dimension, clearing.value, clearNote.trim() || undefined);
      setClearing(null);
      setClearNote('');
      load();
    } catch (err: any) {
      setError(err.message || 'Failed to clear the red zone');
    }
  };

  return (
    <div className="flex flex-col">
      <div className="px-5 py-3 flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.1]">
        <p className="text-[11px] text-[#77716c] max-w-2xl leading-relaxed">
          Callers with repeated findings. Watch only records; Elevated gets half the limit; Critical is blocked. Detector
          levels act only when Red zones is set to Enforce; a pinned level always acts. Clearing also lifts the caller’s ban.
        </p>
        <div className="flex items-center gap-3">
          <div className="flex border-t border-l border-white/[0.12]" role="tablist">
            {(['active', 'history'] as const).map(t => (
              <button
                key={t}
                role="tab"
                aria-selected={tab === t}
                onClick={() => {
                  setTab(t);
                  setPage(0);
                }}
                className={`px-2.5 py-1.5 border-r border-b border-white/[0.12] font-mono text-[11px] ${
                  tab === t ? 'bg-white/[0.08] text-[#f2efe9] shadow-[inset_0_-2px_0_0_#ef233c]' : 'text-[#8f8a85] hover:text-[#f2efe9]'
                }`}
              >
                {t === 'active' ? 'Active' : 'History'}
              </button>
            ))}
          </div>
          <button onClick={load} disabled={loading} aria-label="Refresh" className="text-[#8f8a85] hover:text-[#f2efe9] disabled:opacity-50">
            <RotateCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
          <button
            onClick={() => setPinTarget(pinTarget ? null : 'new')}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 border border-white/[0.14] text-xs text-[#f2efe9] hover:border-[#ef233c]"
          >
            {pinTarget ? <X className="w-3.5 h-3.5" /> : <Pin className="w-3.5 h-3.5" />}
            {pinTarget ? 'Close' : 'Pin level'}
          </button>
        </div>
      </div>

      {pinTarget && (
        <PinForm
          target={pinTarget === 'new' ? null : pinTarget}
          onDone={() => {
            setPinTarget(null);
            setTab('active');
            load();
          }}
        />
      )}

      {error && (
        <div className="m-5 p-3 border-l-2 border-[#f43f5e] bg-[#93000a]/15 text-xs text-[#ffdad6] flex items-center gap-2" role="alert">
          <AlertCircle className="w-4 h-4 text-[#f43f5e] shrink-0" />
          <span className="flex-1">{error}</span>
        </div>
      )}

      {clearing && (
        <div className="mx-5 mt-4 p-3 border border-white/[0.12] flex flex-wrap items-center gap-3 text-xs">
          <span className="text-[#c9c4bd]">
            Clear {OVERRIDE_DIMENSION_LABEL[clearing.dimension].toLowerCase()} <span className="font-mono text-[#f2efe9]">{clearing.value}</span>
            {clearing.bannedUntil ? ' and lift its ban' : ''}?
          </span>
          <input value={clearNote} onChange={e => setClearNote(e.target.value)} maxLength={500} placeholder="Note (optional)" className="field text-xs flex-1 min-w-[12rem]" />
          <button onClick={confirmClear} className="px-3 py-1.5 bg-[#ef233c] text-white font-semibold">Clear</button>
          <button onClick={() => setClearing(null)} className="text-[#8f8a85]">Cancel</button>
        </div>
      )}

      {tab === 'active' ? (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse min-w-[820px]">
            <thead>
              <tr className="field-label border-b border-white/[0.1]">
                <th className="px-5 py-2 font-normal">Level</th>
                <th className="py-2 pr-4 font-normal">Caller</th>
                <th className="py-2 pr-4 font-normal">Findings</th>
                <th className="py-2 pr-4 font-normal">Seen</th>
                <th className="py-2 pr-4 font-normal">Expires</th>
                <th className="py-2 pr-4 font-normal">Ban</th>
                <th className="py-2 pr-5 font-normal" />
              </tr>
            </thead>
            <tbody>
              {loading && zones.length === 0 ? (
                <tr><td colSpan={7} className="px-5 py-6 text-[#77716c] font-mono">Loading…</td></tr>
              ) : zones.length === 0 ? (
                <tr><td colSpan={7} className="px-5 py-6 text-[#8f8a85]">No callers in a red zone.</td></tr>
              ) : (
                zones.map(z => (
                  <tr key={`${z.dimension}:${z.value}`} className="border-b border-white/[0.06] last:border-b-0 align-top">
                    <td className="px-5 py-2.5 whitespace-nowrap">
                      <span className={`stamp ${ZONE_LEVEL_TONE[z.level]}`}>{ZONE_LEVEL_LABEL[z.level]}</span>
                      {z.pinned && <span className="ml-1.5 text-[10px] font-mono text-[#8f8a85]">pinned</span>}
                      <p className="mt-1 text-[11px] text-[#77716c]">{ZONE_ACTION_LABEL[z.action] ?? z.action}</p>
                    </td>
                    <td className="py-2.5 pr-4">
                      <span className="text-[11px] text-[#8f8a85]">{OVERRIDE_DIMENSION_LABEL[z.dimension]}</span>
                      <p className="font-mono text-[#f2efe9] break-all max-w-[16rem]">{z.value}</p>
                    </td>
                    <td className="py-2.5 pr-4 text-[#c9c4bd]">
                      {Object.entries(z.reasons).map(([code, count]) => (
                        <p key={code}>{findingLabel(code)} <span className="font-mono text-[#77716c]">x{count}</span></p>
                      ))}
                    </td>
                    <td className="py-2.5 pr-4 font-mono text-[11px] text-[#8f8a85] whitespace-nowrap">
                      <p>first {formatWhen(z.firstSeen)}</p>
                      <p>last {formatWhen(z.lastSeen)}</p>
                    </td>
                    <td className="py-2.5 pr-4 font-mono text-[11px] text-[#8f8a85] whitespace-nowrap">{z.expiresAt ? formatWhen(z.expiresAt) : 'Until cleared'}</td>
                    <td className="py-2.5 pr-4 text-[11px] whitespace-nowrap">
                      {z.bannedUntil ? (
                        <span className="text-[#f43f5e]" title={z.banReason ? describeReason(z.banReason) : undefined}>
                          until {formatWhen(z.bannedUntil)}
                        </span>
                      ) : (
                        <span className="text-[#77716c]">-</span>
                      )}
                    </td>
                    <td className="py-2.5 pr-5 text-right whitespace-nowrap">
                      <button onClick={() => setPinTarget({ dimension: z.dimension, value: z.value })} className="text-[11px] font-mono text-[#8f8a85] hover:text-[#f2efe9] mr-3">
                        Pin
                      </button>
                      <button onClick={() => setClearing(z)} className="text-[11px] font-mono text-[#8f8a85] hover:text-[#f43f5e]">
                        Clear
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      ) : (
        <>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse min-w-[760px]">
              <thead>
                <tr className="field-label border-b border-white/[0.1]">
                  <th className="px-5 py-2 font-normal">When</th>
                  <th className="py-2 pr-4 font-normal">Caller</th>
                  <th className="py-2 pr-4 font-normal">Change</th>
                  <th className="py-2 pr-4 font-normal">Why</th>
                  <th className="py-2 pr-5 font-normal">By</th>
                </tr>
              </thead>
              <tbody>
                {(historyData?.content ?? []).length === 0 ? (
                  <tr><td colSpan={5} className="px-5 py-6 text-[#8f8a85]">{loading ? 'Loading…' : 'No changes recorded yet.'}</td></tr>
                ) : (
                  historyData!.content.map(e => (
                    <tr key={e.id} className="border-b border-white/[0.06] last:border-b-0 align-top">
                      <td className="px-5 py-2.5 font-mono text-[11px] text-[#8f8a85] whitespace-nowrap">{formatWhen(e.createdAt)}</td>
                      <td className="py-2.5 pr-4">
                        <span className="text-[11px] text-[#8f8a85]">{OVERRIDE_DIMENSION_LABEL[e.dimension]}</span>
                        <p className="font-mono text-[#f2efe9] break-all max-w-[16rem]">{e.value}</p>
                      </td>
                      <td className="py-2.5 pr-4 font-mono whitespace-nowrap">
                        <span className={ZONE_LEVEL_TONE[e.levelBefore]}>{e.levelBefore === 'NONE' ? 'None' : ZONE_LEVEL_LABEL[e.levelBefore]}</span>
                        <span className="text-[#77716c]"> to </span>
                        <span className={ZONE_LEVEL_TONE[e.levelAfter]}>{e.levelAfter === 'NONE' ? 'None' : ZONE_LEVEL_LABEL[e.levelAfter]}</span>
                      </td>
                      <td className="py-2.5 pr-4 text-[#c9c4bd]">
                        {findingLabel(e.reason)}
                        {e.note && <p className="text-[11px] text-[#77716c]">{e.note}</p>}
                      </td>
                      <td className="py-2.5 pr-5 text-[#8f8a85] break-all">{e.source === 'OPERATOR' ? e.actor : 'Detector'}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          {historyData && historyData.totalElements > 0 && (
            <Pagination
              page={page}
              size={size}
              sizes={[10, 25, 50]}
              totalPages={historyData.totalPages}
              totalElements={historyData.totalElements}
              onPageChange={setPage}
              onSizeChange={s => {
                setSize(s);
                setPage(0);
              }}
              disabled={loading}
            />
          )}
        </>
      )}
    </div>
  );
};

const PinForm: React.FC<{ target: { dimension: RedZoneDimension; value: string } | null; onDone: () => void }> = ({ target, onDone }) => {
  const [dimension, setDimension] = useState<RedZoneDimension>(target?.dimension ?? 'IP');
  const [value, setValue] = useState(target?.value ?? '');
  const [level, setLevel] = useState<RedZoneLevel>('CRITICAL');
  const [reason, setReason] = useState('');
  const [expiry, setExpiry] = useState<number | null | 'custom'>(EXPIRY_PRESETS[1].ms);
  const [customExpiry, setCustomExpiry] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await pinRedZone({ dimension, value: value.trim(), level, reason: reason.trim() || undefined, expiresAt: expiryToIso(expiry, customExpiry) });
      onDone();
    } catch (err: any) {
      setError(err.message || 'Failed to pin the red zone');
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={submit} className="px-5 py-4 border-b border-white/[0.1] grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3 bg-white/[0.02]">
      <div className="flex flex-col gap-1.5">
        <label className="field-label" htmlFor="pin-dimension">Caller</label>
        <select id="pin-dimension" value={dimension} disabled={Boolean(target)} onChange={e => setDimension(e.target.value as RedZoneDimension)} className="field text-xs disabled:opacity-60">
          {(['IP', 'USER_ID', 'DEVICE'] as RedZoneDimension[]).map(d => (
            <option key={d} value={d}>{OVERRIDE_DIMENSION_LABEL[d]}</option>
          ))}
        </select>
      </div>
      <div className="flex flex-col gap-1.5">
        <label className="field-label" htmlFor="pin-value">Value</label>
        <input id="pin-value" required maxLength={255} readOnly={Boolean(target)} value={value} onChange={e => setValue(e.target.value)} placeholder="203.0.113.7" className="field text-xs font-mono" />
      </div>
      <div className="flex flex-col gap-1.5">
        <span className="field-label">Level</span>
        <div className="grid grid-cols-3 gap-2">
          {LEVELS.map(l => (
            <label key={l} className={`px-2 py-2 border text-xs text-center cursor-pointer ${level === l ? 'border-[#ef233c] text-[#f2efe9]' : 'border-white/[0.12] text-[#8f8a85]'}`}>
              <input type="radio" name="pin-level" checked={level === l} onChange={() => setLevel(l)} className="sr-only" />
              {ZONE_LEVEL_LABEL[l]}
            </label>
          ))}
        </div>
      </div>
      <div className="flex flex-col gap-1.5">
        <label className="field-label" htmlFor="pin-reason">Reason</label>
        <input id="pin-reason" maxLength={500} value={reason} onChange={e => setReason(e.target.value)} placeholder="Kept in the history" className="field text-xs" />
      </div>
      <div className="flex flex-col gap-1.5">
        <label className="field-label" htmlFor="pin-expiry">Expires</label>
        <select
          id="pin-expiry"
          value={expiry === null ? 'never' : String(expiry)}
          onChange={e => {
            const raw = e.target.value;
            setExpiry(raw === 'never' ? null : raw === 'custom' ? 'custom' : Number(raw));
          }}
          className="field text-xs"
        >
          {EXPIRY_PRESETS.map(p => (
            <option key={p.label} value={p.ms === null ? 'never' : String(p.ms)}>
              {p.ms === null ? 'Until cleared' : `In ${p.label.toLowerCase()}`}
            </option>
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
          {saving ? 'Saving…' : `Pin at ${ZONE_LEVEL_LABEL[level]}`}
        </button>
      </div>
    </form>
  );
};
