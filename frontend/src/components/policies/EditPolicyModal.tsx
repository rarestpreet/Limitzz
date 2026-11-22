import React, { useState, useEffect } from 'react';
import { updatePolicy } from '../../api/policies';
import { AlgorithmType, FailMode, KeyStrategyConfig, Policy, PolicyProtection, PolicyStatus, UpdatePolicyRequest } from '../../types/policy';
import { ProtectionSettings } from '../../types/protection';
import { isEmptyProtection } from '../../utils/protection';
import { SensitiveRouteFields } from './SensitiveRouteFields';
import { AdvancedProtectionFields } from './AdvancedProtectionFields';
import { Edit3, X, AlertCircle, ShieldAlert } from 'lucide-react';
import { LIMIT_TYPE_HINT } from '../../utils/policyFormat';
import { KeyStrategySelector } from './KeyStrategySelector';

interface EditPolicyModalProps {
  isOpen: boolean;
  policy: Policy | null;
  projectName: string;
  onClose: () => void;
  onPolicyUpdated: (updated: Policy) => void;
  /** Account protection settings (registry and inherited mode); optional. */
  protectionSettings?: ProtectionSettings | null;
}

export const EditPolicyModal: React.FC<EditPolicyModalProps> = ({
  isOpen,
  policy,
  projectName,
  onClose,
  onPolicyUpdated,
  protectionSettings,
}) => {
  const [name, setName] = useState('');
  const [endpoint, setEndpoint] = useState('');
  const [algorithmType, setAlgorithmType] = useState<AlgorithmType>('TOKEN_BUCKET');

  // Token Bucket fields
  const [capacity, setCapacity] = useState<number>(20);
  const [refillRate, setRefillRate] = useState<number>(5);
  const [refillIntervalMs, setRefillIntervalMs] = useState<number>(1000);
  const [ttlMs, setTtlMs] = useState<number>(60000);

  // Anchored Window fields
  const [windowLimit, setWindowLimit] = useState<number>(100);
  const [windowMs, setWindowMs] = useState<number>(60000);

  // Key Strategy & FailMode & Status
  const [keyStrategy, setKeyStrategy] = useState<KeyStrategyConfig>({ type: 'IP' });
  const [failMode, setFailMode] = useState<FailMode>('FAIL_OPEN');
  const [status, setStatus] = useState<PolicyStatus>('ACTIVE');
  const [protection, setProtection] = useState<PolicyProtection>({});

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Initialize or re-populate when policy prop changes
  useEffect(() => {
    if (policy) {
      setName(policy.name || '');
      setEndpoint(policy.endpoint || '');
      setAlgorithmType(policy.algorithmType || 'TOKEN_BUCKET');

      if (policy.algorithmType === 'TOKEN_BUCKET') {
        const cfg = policy.algorithmConfig as any;
        setCapacity(cfg?.capacity ?? 20);
        setRefillRate(cfg?.refillRate ?? 5);
        setRefillIntervalMs(cfg?.refillIntervalMs ?? 1000);
        setTtlMs(cfg?.ttlMs ?? 60000);
      } else {
        const cfg = policy.algorithmConfig as any;
        setWindowLimit(cfg?.limit ?? 100);
        setWindowMs(cfg?.windowMs ?? 60000);
      }

      setKeyStrategy(policy.keyStrategy || { type: 'IP' });
      setFailMode(policy.failMode || 'FAIL_OPEN');
      setStatus(policy.status || 'ACTIVE');
      setProtection({ ...(policy.protection ?? {}), signalModes: { ...(policy.protection?.signalModes ?? {}) } });
      setError(null);
    }
  }, [policy, isOpen]);

  if (!isOpen || !policy) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);

    const payload: UpdatePolicyRequest = {
      name,
      endpoint: endpoint.startsWith('/') ? endpoint : `/${endpoint}`,
      algorithmType,
      algorithmConfig: algorithmType === 'TOKEN_BUCKET'
        ? {
            capacity: Number(capacity),
            refillRate: Number(refillRate),
            refillIntervalMs: Number(refillIntervalMs),
            ttlMs: Number(ttlMs),
          }
        : {
            limit: Number(windowLimit),
            windowMs: Number(windowMs),
          },
      keyStrategy,
      failMode,
      status,
      // Omitted when nothing was ever set, so untouched policies keep protection = null
      ...(isEmptyProtection(protection) && !policy.protection ? {} : { protection }),
    };

    try {
      const updated = await updatePolicy(policy.id, payload);
      onPolicyUpdated(updated);
      onClose();
    } catch (err: any) {
      setError(err.message || 'Failed to update rate limiting policy');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#060505]/80 backdrop-blur-md animate-in fade-in duration-200 overflow-y-auto">
      <div 
        className="w-full max-w-xl sheet p-6 flex flex-col gap-4 my-8"
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between pb-3 border-b border-white/[0.08]">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 flex items-center justify-center bg-[#ef233c] text-[#060505] chamfer chamfer-sm">
              <Edit3 className="w-4 h-4" />
            </div>
            <div>
              <h3 className="font-[family-name:var(--font-display)] uppercase text-lg font-bold tracking-wide text-[#f2efe9]">Edit policy</h3>
              <span className="text-[11px] text-[#ff5a36] font-mono">
                Project: {projectName} · Policy: {policy.name}
              </span>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1 text-[#8f8a85] hover:text-[#f2efe9] hover:bg-white/[0.06] transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {error && (
          <div className="flex items-center gap-2 p-3 border-l-2 border-[#f43f5e] bg-[#93000a]/15 text-[#ffdad6] text-xs">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* Edit Form */}
        <form onSubmit={handleSubmit} className="flex flex-col gap-4 text-xs">
          {/* Policy Name & Route */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="flex flex-col gap-1">
              <label className="field-label">Name</label>
              <input
                type="text"
                required
                value={name}
                onChange={e => setName(e.target.value)}
                placeholder="e.g. standard-auth-limiter"
                className="field"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label className="field-label">Endpoint</label>
              <input
                type="text"
                required
                value={endpoint}
                onChange={e => setEndpoint(e.target.value)}
                placeholder="/api/v1/auth/login"
                className="field font-mono"
              />
            </div>
          </div>

          {/* Algorithm Type Selection */}
          <div className="flex flex-col gap-1.5">
            <label className="field-label">Limit type</label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setAlgorithmType('TOKEN_BUCKET')}
                className={`p-3 border text-left flex flex-col gap-1 transition-colors ${
                  algorithmType === 'TOKEN_BUCKET'
                    ? 'bg-[#ef233c]/[0.06] border-[#ef233c] text-[#f2efe9] shadow-[inset_3px_0_0_0_#ef233c]'
                    : 'bg-[#080606] border-white/[0.1] text-[#8f8a85] hover:border-white/[0.25]'
                }`}
              >
                <div className="flex items-center gap-1.5 font-mono uppercase tracking-[0.1em] text-xs text-[#f2efe9]">
                  <span>Rate + burst</span>
                </div>
                <span className="text-[10px] text-[#77716c]">
                  {LIMIT_TYPE_HINT.TOKEN_BUCKET}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setAlgorithmType('ANCHORED_WINDOW')}
                className={`p-3 border text-left flex flex-col gap-1 transition-colors ${
                  algorithmType === 'ANCHORED_WINDOW'
                    ? 'bg-[#ef233c]/[0.06] border-[#ef233c] text-[#f2efe9] shadow-[inset_3px_0_0_0_#ef233c]'
                    : 'bg-[#080606] border-white/[0.1] text-[#8f8a85] hover:border-white/[0.25]'
                }`}
              >
                <div className="flex items-center gap-1.5 font-mono uppercase tracking-[0.1em] text-xs text-[#f2efe9]">
                  <span>Fixed window</span>
                </div>
                <span className="text-[10px] text-[#77716c]">
                  {LIMIT_TYPE_HINT.ANCHORED_WINDOW}
                </span>
              </button>
            </div>
          </div>

          {/* Algorithm Config Inputs */}
          {algorithmType === 'TOKEN_BUCKET' ? (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 bg-[#080606] p-3 border border-white/[0.08]">
              <div className="flex flex-col gap-1">
                <label className="field-label">Burst size</label>
                <input
                  type="number"
                  min="1"
                  required
                  value={capacity}
                  onChange={e => setCapacity(Number(e.target.value))}
                  className="field font-mono"
                />
              </div>
              <div className="flex flex-col gap-1">
                <label className="field-label">Requests</label>
                <input
                  type="number"
                  min="1"
                  required
                  value={refillRate}
                  onChange={e => setRefillRate(Number(e.target.value))}
                  className="field font-mono"
                />
              </div>
              <div className="flex flex-col gap-1">
                <label className="field-label">Per (ms)</label>
                <input
                  type="number"
                  min="1"
                  step="any"
                  required
                  value={refillIntervalMs}
                  onChange={e => setRefillIntervalMs(Number(e.target.value))}
                  className="field font-mono"
                />
              </div>
              <div className="flex flex-col gap-1">
                <label className="field-label">Idle expiry (ms)</label>
                <input
                  type="number"
                  min="1"
                  step="any"
                  required
                  value={ttlMs}
                  onChange={e => setTtlMs(Number(e.target.value))}
                  className="field font-mono"
                />
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3 bg-[#080606] p-3 border border-white/[0.08]">
              <div className="flex flex-col gap-1">
                <label className="field-label">Requests</label>
                <input
                  type="number"
                  min="1"
                  required
                  value={windowLimit}
                  onChange={e => setWindowLimit(Number(e.target.value))}
                  className="field font-mono"
                />
              </div>
              <div className="flex flex-col gap-1">
                <label className="field-label">Window (ms)</label>
                <input
                  type="number"
                  min="1"
                  step="any"
                  required
                  value={windowMs}
                  onChange={e => setWindowMs(Number(e.target.value))}
                  className="field font-mono"
                />
              </div>
            </div>
          )}

          {/* Key Strategy Selector */}
          <KeyStrategySelector value={keyStrategy} onChange={setKeyStrategy} />

          <SensitiveRouteFields endpoint={endpoint} value={protection} onChange={setProtection} settings={protectionSettings} />
          <AdvancedProtectionFields value={protection} onChange={setProtection} settings={protectionSettings} />

          {/* Failure Semantics & Status */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {/* Fail Mode */}
            <div className="flex flex-col gap-1.5">
              <label className="field-label">If a decision can’t be made</label>
              <div className="grid grid-cols-2 border border-white/[0.12]">
                <button
                  type="button"
                  onClick={() => setFailMode('FAIL_OPEN')}
                  className={`py-2 text-xs font-mono uppercase tracking-[0.08em] transition-colors ${
                    failMode === 'FAIL_OPEN'
                      ? 'bg-[#4edea3]/10 text-[#4edea3] font-bold shadow-[inset_0_-2px_0_0_#4edea3]'
                      : 'text-[#8f8a85] hover:text-[#f2efe9]'
                  }`}
                >
                  Allow
                </button>
                <button
                  type="button"
                  onClick={() => setFailMode('FAIL_CLOSED')}
                  className={`py-2 text-xs font-mono uppercase tracking-[0.08em] transition-colors ${
                    failMode === 'FAIL_CLOSED'
                      ? 'bg-[#f43f5e]/10 text-[#f43f5e] font-bold shadow-[inset_0_-2px_0_0_#f43f5e]'
                      : 'text-[#8f8a85] hover:text-[#f2efe9]'
                  }`}
                >
                  Block
                </button>
              </div>
            </div>

            {/* Status */}
            <div className="flex flex-col gap-1.5">
              <label className="field-label">Status</label>
              <div className="grid grid-cols-2 border border-white/[0.12]">
                <button
                  type="button"
                  onClick={() => setStatus('ACTIVE')}
                  className={`py-2 text-xs font-mono uppercase tracking-[0.08em] transition-colors ${
                    status === 'ACTIVE'
                      ? 'bg-[#4edea3]/10 text-[#4edea3] font-bold shadow-[inset_0_-2px_0_0_#4edea3]'
                      : 'text-[#8f8a85] hover:text-[#f2efe9]'
                  }`}
                >
                  ACTIVE
                </button>
                <button
                  type="button"
                  onClick={() => setStatus('INACTIVE')}
                  className={`py-2 text-xs font-mono uppercase tracking-[0.08em] transition-colors ${
                    status === 'INACTIVE'
                      ? 'bg-[#ff5a36]/10 text-[#ff5a36] font-bold shadow-[inset_0_-2px_0_0_#ff5a36]'
                      : 'text-[#8f8a85] hover:text-[#f2efe9]'
                  }`}
                >
                  INACTIVE
                </button>
              </div>
            </div>
          </div>

          {/* Action Buttons */}
          <div className="flex items-center justify-end gap-3 pt-3 border-t border-white/[0.08]">
            <button
              type="button"
              onClick={onClose}
              disabled={loading}
              className="px-4 py-2 border border-white/[0.14] hover:border-white/30 text-xs font-medium text-[#8f8a85] hover:text-[#f2efe9] transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={loading}
              className="px-5 py-2 bg-[#ef233c] hover:bg-[#ff3b52] press text-xs font-[family-name:var(--font-display)] font-bold uppercase tracking-[0.06em] text-[#060505] disabled:opacity-50"
            >
              {loading ? 'Saving…' : 'Save changes'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
