import React, { useState, useEffect } from 'react';
import { fetchApiKeys, updateApiKeyStatus, revokeApiKey } from '../../api/apiKeys';
import { ApiKey, ApiKeyCreatedResponse, ApiKeyStatus } from '../../types/apiKey';
import { CreateKeyModal } from './CreateKeyModal';
import { KeySecretModal } from './KeySecretModal';
import { SectionHead } from '../fx/SectionHead';
import { Plus, Trash2, Power, AlertCircle, RotateCw } from 'lucide-react';

// Free-plan limits, mirrored from the docs page
const MAX_ACTIVE_KEYS = 2;
const DAILY_CHECKS_PER_KEY = 2000;
const LIFETIME_CHECKS_PER_KEY = 10000;

const STATUS_STAMP: Record<ApiKeyStatus, string> = {
  ACTIVE: 'text-[#4edea3]',
  INACTIVE: 'text-[#ff5a36]',
  TERMINATED: 'text-[#f43f5e]',
};

export const KeyStudioView: React.FC = () => {
  const [keys, setKeys] = useState<ApiKey[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [secretModalOpen, setSecretModalOpen] = useState(false);
  const [newlyCreatedKey, setNewlyCreatedKey] = useState<ApiKeyCreatedResponse | null>(null);

  const loadKeys = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchApiKeys();
      setKeys(Array.isArray(data) ? data.filter(k => k.status !== 'TERMINATED') : []);
    } catch (err: any) {
      setError(err.message || 'Failed to load API keys');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadKeys();
  }, []);

  const handleStatusToggle = async (key: ApiKey) => {
    const nextStatus: ApiKeyStatus = key.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE';
    try {
      await updateApiKeyStatus(key.id, nextStatus);
      setKeys(prev =>
        prev.map(k => (k.id === key.id ? { ...k, status: nextStatus } : k))
      );
    } catch (err: any) {
      alert(`Could not update status: ${err.message}`);
    }
  };

  const handleRevokeKey = async (keyId: string, keyName: string) => {
    if (!window.confirm(`Are you sure you want to permanently revoke API key "${keyName}"? This action cannot be undone.`)) {
      return;
    }
    try {
      await revokeApiKey(keyId);
      setKeys(prev => prev.filter(k => k.id !== keyId));
    } catch (err: any) {
      alert(`Could not revoke key: ${err.message}`);
    }
  };

  const handleKeyCreated = (created: ApiKeyCreatedResponse) => {
    setNewlyCreatedKey(created);
    setSecretModalOpen(true);
    loadKeys();
  };

  const activeKeysCount = keys.filter(k => k.status === 'ACTIVE').length;
  const atKeyLimit = activeKeysCount >= MAX_ACTIVE_KEYS;

  const facts = [
    { value: `${activeKeysCount}/${MAX_ACTIVE_KEYS}`, label: 'Active keys on your plan' },
    { value: DAILY_CHECKS_PER_KEY.toLocaleString(), label: 'Checks per key, per day' },
    { value: LIFETIME_CHECKS_PER_KEY.toLocaleString(), label: 'Checks per key, lifetime' },
    { value: 'X-API-Key', label: 'Header your backend sends' },
  ];

  return (
    <div className="w-full py-12 px-4 sm:px-6 lg:px-8 max-w-site mx-auto flex flex-col gap-8">
      <SectionHead
        index="K"
        label="Key studio"
        jp="鍵"
        title="API keys"
        aside={
          <div className="flex items-center gap-3">
            <button
              onClick={loadKeys}
              title="Refresh keys"
              className="p-2.5 text-[#8f8a85] hover:text-[#f2efe9] border border-white/[0.12] hover:border-white/30 transition-colors"
            >
              <RotateCw className="w-4 h-4" />
            </button>
            <button
              onClick={() => setCreateModalOpen(true)}
              disabled={atKeyLimit}
              title={atKeyLimit ? `Your plan allows ${MAX_ACTIVE_KEYS} active keys. Deactivate or revoke one first.` : undefined}
              className="flex items-center gap-2 px-4 py-2.5 bg-[#ef233c] hover:bg-[#ff3b52] press text-[#060505] font-[family-name:var(--font-display)] font-bold uppercase tracking-[0.06em] text-xs disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <Plus className="w-4 h-4" />
              New key
            </button>
          </div>
        }
      />

      <p className="-mt-3 text-sm text-[#8f8a85] max-w-2xl">
        Your backend sends one of these keys with every check. Keys are shown in full only once, at creation. Store them like
        passwords.
      </p>

      {/* Mobile action */}
      <button
        onClick={() => setCreateModalOpen(true)}
        disabled={atKeyLimit}
        className="md:hidden self-start flex items-center gap-2 px-4 py-2.5 bg-[#ef233c] press text-[#060505] font-[family-name:var(--font-display)] font-bold uppercase tracking-[0.06em] text-xs disabled:opacity-40"
      >
        <Plus className="w-4 h-4" />
        New key
      </button>

      {/* Facts strip */}
      <dl className="grid grid-cols-2 lg:grid-cols-4 border-t border-l border-white/[0.1]">
        {facts.map(f => (
          <div key={f.label} className="border-r border-b border-white/[0.1] px-5 py-4">
            <dt className="font-[family-name:var(--font-display)] text-2xl font-bold text-[#f2efe9] leading-none">{f.value}</dt>
            <dd className="mt-2 field-label normal-case tracking-normal text-[11px]">{f.label}</dd>
          </div>
        ))}
      </dl>

      {error && (
        <div className="p-4 border border-[#f43f5e]/40 bg-[#93000a]/15 text-xs text-[#ffdad6] flex items-center gap-2">
          <AlertCircle className="w-4 h-4 text-[#f43f5e] shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Key register */}
      <div className="panel">
        <div className="px-5 py-3 border-b border-white/[0.1] flex items-center justify-between">
          <span className="field-label">Register</span>
          <span className="font-mono text-[11px] text-[#77716c]">{keys.length} key(s)</span>
        </div>

        {loading ? (
          <div className="p-12 flex items-center justify-center gap-3 text-[#8f8a85]">
            <RotateCw className="w-4 h-4 animate-spin text-[#ef233c]" />
            <span className="text-xs font-mono">Loading keys…</span>
          </div>
        ) : keys.length === 0 ? (
          <div className="p-12 flex flex-col items-start gap-4 max-w-md">
            <span className="font-[family-name:var(--font-jp)] text-4xl text-[#ef233c]">空</span>
            <div>
              <p className="font-[family-name:var(--font-display)] uppercase text-xl font-bold text-[#f2efe9]">No keys yet</p>
              <p className="mt-1 text-sm text-[#8f8a85]">Create a key, then call the check endpoint from your backend before serving a request.</p>
            </div>
            <button
              onClick={() => setCreateModalOpen(true)}
              className="flex items-center gap-2 px-4 py-2.5 bg-[#ef233c] hover:bg-[#ff3b52] press text-[#060505] font-[family-name:var(--font-display)] font-bold uppercase tracking-[0.06em] text-xs"
            >
              <Plus className="w-3.5 h-3.5" />
              Create first key
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-white/[0.1] field-label">
                  <th className="py-3 px-5 font-normal">Name / prefix</th>
                  <th className="py-3 px-5 font-normal">Status</th>
                  <th className="py-3 px-5 font-normal text-right">Checks</th>
                  <th className="py-3 px-5 font-normal">Created</th>
                  <th className="py-3 px-5 font-normal">Expires</th>
                  <th className="py-3 px-5 font-normal text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="text-[#e5e1e4]">
                {keys.map(key => (
                  <tr key={key.id} className="border-b border-white/[0.06] last:border-b-0 hover:bg-white/[0.02] transition-colors">
                    <td className="py-4 px-5">
                      <div className="flex flex-col">
                        <span className="font-semibold text-sm text-[#f2efe9]">{key.name}</span>
                        <code className="text-[11px] font-mono text-[#77716c] mt-0.5">
                          {key.keyPrefix || key.prefix || (key.id ? `limitzz_${key.id.slice(0, 8)}` : 'limitzz_')}
                          <span className="text-[#3a3330]">••••••••</span>
                        </code>
                      </div>
                    </td>

                    <td className="py-4 px-5">
                      <span className={`stamp ${STATUS_STAMP[key.status]}`}>{key.status}</span>
                    </td>

                    <td className="py-4 px-5 font-mono text-right tabular-nums text-[#f2efe9]">
                      {((key.usageCount ?? key.usage) || 0).toLocaleString()}
                    </td>

                    <td className="py-4 px-5 font-mono text-[#8f8a85]">
                      {key.createdAt ? new Date(key.createdAt).toLocaleDateString() : '—'}
                    </td>

                    <td className="py-4 px-5 font-mono text-[#8f8a85]">
                      {key.expiresAt ? new Date(key.expiresAt).toLocaleDateString() : <span className="text-[#77716c]">Never</span>}
                    </td>

                    <td className="py-4 px-5">
                      <div className="flex items-center justify-end gap-1">
                        <button
                          onClick={() => handleStatusToggle(key)}
                          title={key.status === 'ACTIVE' ? 'Deactivate key' : 'Activate key'}
                          className={`p-2 border transition-colors ${
                            key.status === 'ACTIVE'
                              ? 'border-white/[0.1] text-[#8f8a85] hover:text-[#ff5a36] hover:border-[#ff5a36]/50'
                              : 'border-[#4edea3]/40 text-[#4edea3] hover:bg-[#4edea3]/10'
                          }`}
                        >
                          <Power className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => handleRevokeKey(key.id, key.name)}
                          title="Revoke key permanently"
                          className="p-2 border border-white/[0.1] text-[#8f8a85] hover:text-[#f43f5e] hover:border-[#f43f5e]/50 transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <CreateKeyModal
        isOpen={createModalOpen}
        onClose={() => setCreateModalOpen(false)}
        onKeyCreated={handleKeyCreated}
      />

      <KeySecretModal
        keyData={newlyCreatedKey}
        onClose={() => {
          setSecretModalOpen(false);
          setNewlyCreatedKey(null);
        }}
      />
    </div>
  );
};
