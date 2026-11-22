import React, { useState, useEffect, useCallback, useRef } from 'react';
import { fetchApiKeys, countApiKeys, updateApiKeyStatus, revokeApiKey } from '../../api/apiKeys';
import { ApiKey, ApiKeyCreatedResponse, ApiKeyStatus } from '../../types/apiKey';
import { PageResponse } from '../../types/pagination';
import { CreateKeyModal } from './CreateKeyModal';
import { KeySecretModal } from './KeySecretModal';
import { EditKeyModal } from './EditKeyModal';
import { SectionHead } from '../fx/SectionHead';
import { Pagination } from '../ui/Pagination';
import { useDebouncedValue } from '../../hooks/useTimers';
import { usePlanLimits } from '../../hooks/usePlanLimits';
import { splitIpList } from '../../utils/ipList';
import { Plus, Trash2, Power, AlertCircle, RotateCw, Search, X, Edit3 } from 'lucide-react';


const STATUS_STAMP: Record<ApiKeyStatus, string> = {
  ACTIVE: 'text-[#4edea3]',
  INACTIVE: 'text-[#ff5a36]',
  TERMINATED: 'text-[#f43f5e]',
};

const STATUS_FILTERS: { value: '' | ApiKeyStatus; label: string }[] = [
  { value: '', label: 'All' },
  { value: 'ACTIVE', label: 'Active' },
  { value: 'INACTIVE', label: 'Inactive' },
];

/** Expired keys are reported by the backend, but also derived locally so the UI is right between sweeps. */
function isKeyExpired(key: ApiKey): boolean {
  return Boolean(key.isExpired) || (!!key.expiresAt && new Date(key.expiresAt).getTime() <= Date.now());
}

export const KeyStudioView: React.FC = () => {
  const { maxActiveKeys, dailyChecksPerKey, lifetimeChecksPerKey } = usePlanLimits();
  const [pageData, setPageData] = useState<PageResponse<ApiKey> | null>(null);
  const [page, setPage] = useState(0);
  const [size, setSize] = useState(5);
  const [searchInput, setSearchInput] = useState('');
  const [statusFilter, setStatusFilter] = useState<'' | ApiKeyStatus>('');
  const search = useDebouncedValue(searchInput.trim(), 300);

  const [activeKeysCount, setActiveKeysCount] = useState(0);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [busyKeyId, setBusyKeyId] = useState<string | null>(null);

  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [secretModalOpen, setSecretModalOpen] = useState(false);
  const [newlyCreatedKey, setNewlyCreatedKey] = useState<ApiKeyCreatedResponse | null>(null);
  const [editingKey, setEditingKey] = useState<ApiKey | null>(null);

  const keys = pageData?.content ?? [];
  const requestId = useRef(0);

  const loadKeys = useCallback(async () => {
    const id = ++requestId.current;
    setLoading(true);
    setError(null);
    try {
      const [data, active] = await Promise.all([
        fetchApiKeys({ page, size, search: search || undefined, status: statusFilter || undefined }),
        countApiKeys('ACTIVE'),
      ]);
      if (id !== requestId.current) return; // a newer request superseded this one
      // A revoke can empty the last page; step back instead of showing an empty table
      if (data.content.length === 0 && page > 0) {
        setPage(page - 1);
        return;
      }
      setPageData(data);
      setActiveKeysCount(active);
    } catch (err: any) {
      setError(err.message || 'Failed to load API keys');
    } finally {
      if (id === requestId.current) setLoading(false);
    }
  }, [page, size, search, statusFilter]);

  useEffect(() => {
    loadKeys();
  }, [loadKeys]);

  // A new search starts from the first page (status and page-size handlers reset it directly)
  useEffect(() => {
    setPage(0);
  }, [search]);

  const changeStatusFilter = (value: '' | ApiKeyStatus) => {
    setStatusFilter(value);
    setPage(0);
  };

  const changeSize = (value: number) => {
    setSize(value);
    setPage(0);
  };

  const handleStatusToggle = async (key: ApiKey) => {
    const nextStatus: ApiKeyStatus = key.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE';
    setBusyKeyId(key.id);
    setError(null);
    try {
      await updateApiKeyStatus(key.id, nextStatus);
      await loadKeys();
    } catch (err: any) {
      setError(`Could not ${nextStatus === 'ACTIVE' ? 'activate' : 'deactivate'} “${key.name}”: ${err.message}`);
    } finally {
      setBusyKeyId(null);
    }
  };

  const handleRevokeKey = async (keyId: string, keyName: string) => {
    if (!window.confirm(`Are you sure you want to permanently revoke API key "${keyName}"? This action cannot be undone.`)) {
      return;
    }
    setBusyKeyId(keyId);
    setError(null);
    try {
      await revokeApiKey(keyId);
      await loadKeys();
    } catch (err: any) {
      setError(`Could not revoke “${keyName}”: ${err.message}`);
    } finally {
      setBusyKeyId(null);
    }
  };

  const handleKeyCreated = (created: ApiKeyCreatedResponse) => {
    setNewlyCreatedKey(created);
    setSecretModalOpen(true);

    // Show the new key at once, even before the reload answers
    if (created.id) {
      const optimistic: ApiKey = {
        id: created.id,
        name: created.name,
        prefix: created.prefix ?? created.keyPrefix,
        usage: 0,
        status: 'ACTIVE',
        expiresAt: created.expiresAt ?? null,
        isExpired: false,
        allowedIps: created.allowedIps ?? null,
        scopes: created.scopes ?? ['CHECK'],
        createdAt: created.createdAt ?? new Date().toISOString(),
      };
      setPageData(prev =>
        prev
          ? { ...prev, content: [optimistic, ...prev.content.filter(k => k.id !== optimistic.id)].slice(0, size), totalElements: prev.totalElements + 1 }
          : prev
      );
      setActiveKeysCount(c => c + 1);
    }

    // New keys sort first; a filter or a later page would hide the key that was just created.
    // Changing any of these reloads through the effect above, otherwise reload directly.
    const needsReset = page !== 0 || statusFilter === 'INACTIVE' || searchInput !== '';
    if (needsReset) {
      setSearchInput('');
      if (statusFilter === 'INACTIVE') setStatusFilter('');
      setPage(0);
    } else {
      loadKeys();
    }
  };

  const atKeyLimit = activeKeysCount >= maxActiveKeys;
  const filtering = Boolean(search || statusFilter);

  const facts = [
    { value: `${activeKeysCount}/${maxActiveKeys}`, label: 'Active keys on your plan' },
    { value: dailyChecksPerKey.toLocaleString(), label: 'Checks per key, per day' },
    { value: lifetimeChecksPerKey.toLocaleString(), label: 'Checks per key, lifetime' },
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
              title={atKeyLimit ? `Your plan allows ${maxActiveKeys} active keys. Deactivate or revoke one first.` : undefined}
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
        <div className="p-4 border-l-2 border-[#f43f5e] bg-[#93000a]/15 text-xs text-[#ffdad6] flex items-center gap-2" role="alert">
          <AlertCircle className="w-4 h-4 text-[#f43f5e] shrink-0" />
          <span className="flex-1">{error}</span>
          <button onClick={() => setError(null)} className="text-[#f43f5e] hover:opacity-80" aria-label="Dismiss">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Key register */}
      <div className="panel">
        <div className="px-5 py-3 border-b border-white/[0.1] flex flex-wrap items-center justify-between gap-3">
          <span className="field-label">Register</span>
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-[#77716c] pointer-events-none" />
              <input
                type="search"
                value={searchInput}
                onChange={e => setSearchInput(e.target.value)}
                placeholder="Search name or prefix"
                aria-label="Search keys by name or prefix"
                className="field !py-1.5 !pl-8 !w-56 font-mono text-xs"
              />
            </div>
            <div className="flex border-t border-l border-white/[0.12]" role="radiogroup" aria-label="Filter by status">
              {STATUS_FILTERS.map(f => (
                <button
                  key={f.label}
                  role="radio"
                  aria-checked={statusFilter === f.value}
                  onClick={() => changeStatusFilter(f.value)}
                  className={`px-2.5 py-1.5 border-r border-b border-white/[0.12] font-mono text-[11px] transition-colors ${
                    statusFilter === f.value ? 'bg-white/[0.08] text-[#f2efe9] shadow-[inset_0_-2px_0_0_#ef233c]' : 'text-[#8f8a85] hover:text-[#f2efe9]'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {loading && !pageData ? (
          <div className="p-12 flex items-center justify-center gap-3 text-[#8f8a85]">
            <RotateCw className="w-4 h-4 animate-spin text-[#ef233c]" />
            <span className="text-xs font-mono">Loading keys…</span>
          </div>
        ) : keys.length === 0 && filtering ? (
          <div className="p-12 text-sm text-[#8f8a85]">
            No keys match these filters.{' '}
            <button
              className="text-[#ff5a36] underline underline-offset-2"
              onClick={() => {
                setSearchInput('');
                changeStatusFilter('');
              }}
            >
              Clear filters
            </button>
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
          <div className={`overflow-x-auto transition-opacity ${loading ? 'opacity-50' : ''}`} aria-busy={loading}>
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-white/[0.1] field-label">
                  <th className="py-3 px-5 font-normal">Name / prefix</th>
                  <th className="py-3 px-5 font-normal">Status</th>
                  <th className="py-3 px-5 font-normal text-right">Checks</th>
                  <th className="py-3 px-5 font-normal">Created</th>
                  <th className="py-3 px-5 font-normal">Expires</th>
                  <th className="py-3 px-5 font-normal" title="Servers allowed to use this key">Allowed server IPs</th>
                  <th className="py-3 px-5 font-normal text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="text-[#e5e1e4]">
                {keys.map(key => {
                  const expired = isKeyExpired(key);
                  const ips = splitIpList(key.allowedIps);
                  return (
                  <tr key={key.id} className="border-b border-white/[0.06] last:border-b-0 hover:bg-white/[0.02] transition-colors">
                    <td className="py-4 px-5">
                      <div className="flex flex-col">
                        <span className="font-semibold text-sm text-[#f2efe9]">
                          {key.name}
                          {key.scopes?.includes('MANAGE') && (
                            <span className="ml-2 stamp text-[#ff5a36] align-middle" title="Can create and edit projects and policies">Manage</span>
                          )}
                        </span>
                        <code className="text-[11px] font-mono text-[#77716c] mt-0.5">
                          {key.prefix || key.keyPrefix || 'limitzz_'}
                          <span className="text-[#3a3330]">••••••••</span>
                        </code>
                      </div>
                    </td>

                    <td className="py-4 px-5">
                      {expired ? (
                        <span className="stamp text-[#f43f5e]" title="This key has expired and no longer works.">Expired</span>
                      ) : (
                        <span className={`stamp ${STATUS_STAMP[key.status]}`}>{key.status}</span>
                      )}
                    </td>

                    <td className="py-4 px-5 font-mono text-right tabular-nums text-[#f2efe9]">
                      {(key.usage ?? key.usageCount ?? 0).toLocaleString()}
                    </td>

                    <td className="py-4 px-5 font-mono text-[#8f8a85]">
                      {key.createdAt ? new Date(key.createdAt).toLocaleDateString() : '—'}
                    </td>

                    <td className="py-4 px-5 font-mono text-[#8f8a85]">
                      {key.expiresAt ? (
                        <span className={expired ? 'text-[#f43f5e]' : ''} title={new Date(key.expiresAt).toLocaleString()}>
                          {new Date(key.expiresAt).toLocaleDateString()}
                        </span>
                      ) : (
                        <span className="text-[#77716c]">Never</span>
                      )}
                    </td>

                    <td className="py-4 px-5 font-mono text-[11px]">
                      {ips.length === 0 ? (
                        <span className="text-[#77716c]">Any</span>
                      ) : (
                        <span className="text-[#c9c4bd]" title={ips.join(', ')}>
                          {ips[0]}
                          {ips.length > 1 && <span className="text-[#77716c]"> +{ips.length - 1}</span>}
                        </span>
                      )}
                    </td>

                    <td className="py-4 px-5">
                      <div className="flex items-center justify-end gap-1">
                        <button
                          onClick={() => setEditingKey(key)}
                          disabled={busyKeyId === key.id}
                          aria-label={`Edit ${key.name}`}
                          title="Edit name and allowed server IPs"
                          className="p-2 border border-white/[0.1] text-[#8f8a85] hover:text-[#f2efe9] hover:border-white/30 transition-colors disabled:opacity-30"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => handleStatusToggle(key)}
                          disabled={expired || busyKeyId === key.id}
                          aria-label={key.status === 'ACTIVE' ? `Deactivate ${key.name}` : `Activate ${key.name}`}
                          title={
                            expired
                              ? 'This key has expired and cannot be reactivated. Please generate a new key.'
                              : key.status === 'ACTIVE'
                                ? 'Deactivate key'
                                : atKeyLimit
                                  ? `Your plan allows ${maxActiveKeys} active keys. Deactivate another key first.`
                                  : 'Activate key'
                          }
                          className={`p-2 border transition-colors disabled:opacity-30 disabled:cursor-not-allowed ${
                            key.status === 'ACTIVE'
                              ? 'border-white/[0.1] text-[#8f8a85] hover:text-[#ff5a36] hover:border-[#ff5a36]/50'
                              : 'border-[#4edea3]/40 text-[#4edea3] hover:bg-[#4edea3]/10'
                          }`}
                        >
                          <Power className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => handleRevokeKey(key.id, key.name)}
                          disabled={busyKeyId === key.id}
                          aria-label={`Revoke ${key.name}`}
                          title="Revoke key permanently"
                          className="p-2 border border-white/[0.1] text-[#8f8a85] hover:text-[#f43f5e] hover:border-[#f43f5e]/50 transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {pageData && pageData.totalElements > 0 && (
          <Pagination
            page={pageData.pageNumber}
            size={size}
            totalPages={pageData.totalPages}
            totalElements={pageData.totalElements}
            onPageChange={setPage}
            onSizeChange={changeSize}
            disabled={loading}
          />
        )}
      </div>

      <CreateKeyModal
        isOpen={createModalOpen}
        onClose={() => setCreateModalOpen(false)}
        onKeyCreated={handleKeyCreated}
      />

      <EditKeyModal
        apiKey={editingKey}
        expired={editingKey ? isKeyExpired(editingKey) : false}
        onClose={() => setEditingKey(null)}
        onSaved={() => {
          setEditingKey(null);
          loadKeys();
        }}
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
