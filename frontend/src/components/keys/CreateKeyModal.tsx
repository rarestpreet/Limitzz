import React, { useMemo, useState } from 'react';
import { createApiKey } from '../../api/apiKeys';
import { ApiKeyCreatedResponse } from '../../types/apiKey';
import { parseIpList } from '../../utils/ipList';
import { Key, X, AlertCircle } from 'lucide-react';

interface CreateKeyModalProps {
  isOpen: boolean;
  onClose: () => void;
  onKeyCreated: (key: ApiKeyCreatedResponse) => void;
}

type ExpiryPreset = 'never' | '30' | '60' | '90' | 'custom';

const PRESETS: { id: ExpiryPreset; label: string }[] = [
  { id: 'never', label: 'Never' },
  { id: '30', label: '30 days' },
  { id: '60', label: '60 days' },
  { id: '90', label: '90 days' },
  { id: 'custom', label: 'Custom' },
];

const DAY_MS = 24 * 60 * 60 * 1000;

function toDateInput(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Resolves the chosen preset to an expiry instant (custom dates expire at the end of that local day). */
function resolveExpiry(preset: ExpiryPreset, customDate: string): Date | null {
  if (preset === 'never') return null;
  if (preset === 'custom') {
    if (!customDate) return null;
    const [y, m, d] = customDate.split('-').map(Number);
    return new Date(y, m - 1, d, 23, 59, 59);
  }
  return new Date(Date.now() + Number(preset) * DAY_MS);
}

export const CreateKeyModal: React.FC<CreateKeyModalProps> = ({
  isOpen,
  onClose,
  onKeyCreated,
}) => {
  const [name, setName] = useState('');
  const [preset, setPreset] = useState<ExpiryPreset>('never');
  const [customDate, setCustomDate] = useState('');
  const [allowedIps, setAllowedIps] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const ipList = useMemo(() => parseIpList(allowedIps), [allowedIps]);
  const expiry = resolveExpiry(preset, customDate);
  const customMissing = preset === 'custom' && !customDate;

  if (!isOpen) return null;

  const reset = () => {
    setName('');
    setPreset('never');
    setCustomDate('');
    setAllowedIps('');
    setError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (ipList.invalid.length > 0 || customMissing) return;
    setLoading(true);
    setError(null);

    try {
      const resp = await createApiKey({
        name: name.trim(),
        expiresAt: expiry ? expiry.toISOString() : null,
        allowedIps: ipList.value,
      });
      onKeyCreated(resp);
      reset();
      onClose();
    } catch (err: any) {
      setError(err.message || 'Failed to create API key');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#060505]/80 backdrop-blur-md animate-in fade-in duration-200 overflow-y-auto">
      <div
        className="w-full max-w-lg sheet p-6 flex flex-col gap-4 my-8"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-center justify-between pb-3 border-b border-white/[0.08]">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 flex items-center justify-center bg-[#ef233c] text-[#060505] chamfer chamfer-sm">
              <Key className="w-4 h-4" />
            </div>
            <h3 className="font-[family-name:var(--font-display)] uppercase text-lg font-bold tracking-wide text-[#f2efe9]">New API key</h3>
          </div>
          <button
            onClick={onClose}
            className="text-[#8f8a85] hover:text-[#f2efe9] p-1 hover:bg-white/[0.06] transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {error && (
          <div className="p-3 border-l-2 border-[#f43f5e] bg-[#93000a]/15 text-xs text-[#ffdad6] flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-[#f43f5e] shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="flex flex-col gap-5">
          <div className="flex flex-col gap-1.5">
            <label className="field-label" htmlFor="key-name">Name</label>
            <input
              id="key-name"
              type="text"
              required
              maxLength={100}
              placeholder="e.g. checkout-service (prod)"
              value={name}
              onChange={e => setName(e.target.value)}
              className="field"
            />
          </div>

          {/* Expiry */}
          <div className="flex flex-col gap-1.5">
            <span className="field-label">Expires</span>
            <div className="grid grid-cols-5 border-t border-l border-white/[0.12]" role="radiogroup" aria-label="Expiry">
              {PRESETS.map(p => (
                <button
                  key={p.id}
                  type="button"
                  role="radio"
                  aria-checked={preset === p.id}
                  onClick={() => setPreset(p.id)}
                  className={`py-2 text-[11px] font-mono border-r border-b border-white/[0.12] transition-colors ${
                    preset === p.id ? 'bg-[#ef233c] text-[#060505] font-bold' : 'text-[#8f8a85] hover:text-[#f2efe9] hover:bg-white/[0.03]'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
            {preset === 'custom' && (
              <input
                type="date"
                aria-label="Expiry date"
                value={customDate}
                min={toDateInput(new Date())}
                onChange={e => setCustomDate(e.target.value)}
                className="field [color-scheme:dark] mt-1"
              />
            )}
            <span className="text-[11px] text-[#77716c]">
              {expiry
                ? `Expires ${expiry.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}. Expired keys stop working and can’t be turned back on.`
                : preset === 'custom'
                  ? 'Pick a date.'
                  : 'The key never expires. Good for production; use an expiry for staging, contractors or CI.'}
            </span>
          </div>

          {/* Allowed IPs */}
          <div className="flex flex-col gap-1.5">
            <label className="field-label" htmlFor="key-ips">Allowed client IPs (optional)</label>
            <textarea
              id="key-ips"
              rows={2}
              placeholder="e.g. 203.0.113.7, 10.0.0.0/16, 2001:db8::/32"
              value={allowedIps}
              onChange={e => setAllowedIps(e.target.value)}
              aria-invalid={ipList.invalid.length > 0}
              className={`field font-mono resize-y ${ipList.invalid.length ? '!border-[#f43f5e]/70' : ''}`}
            />
            {ipList.invalid.length > 0 ? (
              <span className="text-[11px] text-[#f43f5e] font-mono">
                Not a valid IP or CIDR block: {ipList.invalid.join(', ')}
              </span>
            ) : (
              <span className="text-[11px] text-[#77716c]">
                Leave empty to allow any IP. Otherwise this key only answers checks whose <code className="text-[#ff5a36]">clientIp</code> is
                in this list; anything else gets <code className="text-[#ff5a36]">403</code>. IPv4, IPv6 and CIDR, separated by commas.
              </span>
            )}
          </div>

          <div className="pt-2 flex items-center justify-between gap-3 border-t border-white/[0.08]">
            <span className="text-[11px] text-[#77716c]">Your plan allows 2 active keys.</span>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 border border-white/[0.14] hover:border-white/30 text-xs font-medium text-[#8f8a85] hover:text-[#f2efe9] transition-colors"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={loading || !name.trim() || ipList.invalid.length > 0 || customMissing}
                className="px-5 py-2 bg-[#ef233c] hover:bg-[#ff3b52] press text-xs font-[family-name:var(--font-display)] font-bold uppercase tracking-[0.06em] text-[#060505] disabled:opacity-50"
              >
                {loading ? 'Creating…' : 'Create key'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
