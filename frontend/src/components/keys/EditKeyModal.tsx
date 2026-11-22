import React, { useEffect, useMemo, useState } from 'react';
import { updateApiKey } from '../../api/apiKeys';
import { ApiKey } from '../../types/apiKey';
import { parseIpList, splitIpList } from '../../utils/ipList';
import { AllowedIpsField } from './AllowedIpsField';
import { ScopeField } from './ScopeField';
import { ApiKeyScope } from '../../types/apiKey';
import { AlertCircle, AlertTriangle, Edit3, Info, X } from 'lucide-react';

interface EditKeyModalProps {
  apiKey: ApiKey | null;
  expired: boolean;
  onClose: () => void;
  onSaved: (updated: ApiKey) => void;
}

const sameList = (a: string[], b: string[]) => a.length === b.length && a.every(ip => b.includes(ip));

/** Edits a key's name and allowed server IPs (PUT /api-keys/{id}). Expiry can't be changed after creation. */
export const EditKeyModal: React.FC<EditKeyModalProps> = ({ apiKey, expired, onClose, onSaved }) => {
  const [name, setName] = useState('');
  const [allowedIps, setAllowedIps] = useState('');
  const [scopes, setScopes] = useState<ApiKeyScope[]>(['CHECK']);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!apiKey) return;
    setName(apiKey.name);
    setAllowedIps(splitIpList(apiKey.allowedIps).join(', '));
    setScopes(apiKey.scopes && apiKey.scopes.length > 0 ? apiKey.scopes : ['CHECK']);
    setError(null);
  }, [apiKey]);

  const ipList = useMemo(() => parseIpList(allowedIps), [allowedIps]);

  if (!apiKey) return null;

  const before = splitIpList(apiKey.allowedIps);
  const after = splitIpList(ipList.value);
  const ipsChanged = !sameList(before, after);
  const manageBefore = Boolean(apiKey.scopes?.includes('MANAGE'));
  const scopesChanged = manageBefore !== scopes.includes('MANAGE');
  const changed = ipsChanged || scopesChanged || name.trim() !== apiKey.name;

  // What the allowlist change means for live traffic, from the next check onwards
  const removed = before.filter(ip => !after.includes(ip));
  const added = after.filter(ip => !before.includes(ip));
  const impact: { tone: 'warn' | 'info'; text: string } | null =
    !ipsChanged
      ? null
      : after.length === 0
        ? { tone: 'warn', text: 'Removing the list lets any server use this key.' }
        : before.length === 0
          ? { tone: 'warn', text: 'From the next check, only the servers listed here can use this key; every other server gets 403.' }
          : removed.length > 0
            ? { tone: 'warn', text: `From the next check, calls from ${removed.join(', ')} get 403.` }
            : { tone: 'info', text: `From the next check, ${added.join(', ')} can also use this key.` };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (ipList.invalid.length > 0 || !changed) return;
    setSaving(true);
    setError(null);
    try {
      const updated = await updateApiKey(apiKey.id, { name: name.trim(), allowedIps: ipList.value, scopes });
      onSaved(updated);
    } catch (err: any) {
      setError(err.message || 'Could not save changes');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#060505]/80 backdrop-blur-md animate-in fade-in duration-200 overflow-y-auto">
      <div className="w-full max-w-lg sheet p-6 flex flex-col gap-4 my-8" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between pb-3 border-b border-white/[0.08]">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 flex items-center justify-center bg-[#ef233c] text-[#060505] chamfer chamfer-sm shrink-0">
              <Edit3 className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="font-[family-name:var(--font-display)] uppercase text-lg font-bold tracking-wide text-[#f2efe9]">Edit API key</h3>
              <code className="block text-[11px] font-mono text-[#77716c] truncate">{apiKey.prefix}••••••••</code>
            </div>
          </div>
          <button onClick={onClose} aria-label="Close" className="text-[#8f8a85] hover:text-[#f2efe9] p-1 hover:bg-white/[0.06] transition-colors">
            <X className="w-5 h-5" />
          </button>
        </div>

        {error && (
          <div className="p-3 border-l-2 border-[#f43f5e] bg-[#93000a]/15 text-xs text-[#ffdad6] flex items-center gap-2" role="alert">
            <AlertCircle className="w-4 h-4 text-[#f43f5e] shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {expired && (
          <div className="p-3 border-l-2 border-[#f43f5e] bg-[#93000a]/10 text-xs text-[#c9c4bd]">
            This key has expired. You can rename it, but it can’t be used again; create a new key instead.
          </div>
        )}

        <form onSubmit={handleSubmit} className="flex flex-col gap-5">
          <div className="flex flex-col gap-1.5">
            <label className="field-label" htmlFor="edit-key-name">Name</label>
            <input
              id="edit-key-name"
              type="text"
              required
              maxLength={100}
              value={name}
              onChange={e => setName(e.target.value)}
              className="field"
            />
          </div>

          <AllowedIpsField id="edit-key-ips" value={allowedIps} onChange={setAllowedIps} parsed={ipList} />
          <ScopeField id="edit-key-scope-manage" value={scopes} onChange={setScopes} />

          {impact && ipList.invalid.length === 0 && (
            <div
              className={`p-3 border-l-2 text-xs text-[#e5e1e4] flex items-start gap-2.5 ${
                impact.tone === 'warn' ? 'border-[#ff5a36] bg-[#ff5a36]/[0.06]' : 'border-[#4edea3] bg-[#4edea3]/[0.06]'
              }`}
            >
              {impact.tone === 'warn' ? (
                <AlertTriangle className="w-4 h-4 text-[#ff5a36] shrink-0 mt-0.5" />
              ) : (
                <Info className="w-4 h-4 text-[#4edea3] shrink-0 mt-0.5" />
              )}
              <span>{impact.text}</span>
            </div>
          )}

          <dl className="border border-white/[0.1] px-3 py-2.5 text-xs">
            <dt className="field-label">Expires</dt>
            <dd className="mt-1 text-[#f2efe9]">
              {apiKey.expiresAt
                ? new Date(apiKey.expiresAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
                : 'Never'}
              <span className="text-[#77716c]"> · set at creation and can’t be changed</span>
            </dd>
          </dl>

          <div className="pt-2 flex items-center justify-end gap-3 border-t border-white/[0.08]">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 border border-white/[0.14] hover:border-white/30 text-xs font-medium text-[#8f8a85] hover:text-[#f2efe9] transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving || !name.trim() || ipList.invalid.length > 0 || !changed}
              className="px-5 py-2 bg-[#ef233c] hover:bg-[#ff3b52] press text-xs font-[family-name:var(--font-display)] font-bold uppercase tracking-[0.06em] text-[#060505] disabled:opacity-50"
            >
              {saving ? 'Saving…' : 'Save changes'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
