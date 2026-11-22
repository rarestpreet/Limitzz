import React, { useState } from 'react';
import { createPolicy } from '../../api/policies';
import { AlgorithmType, CreatePolicyRequest, FailMode, KeyStrategyConfig, Policy, PolicyProtection } from '../../types/policy';
import { ProtectionSettings } from '../../types/protection';
import { isEmptyProtection } from '../../utils/protection';
import { SensitiveRouteFields } from './SensitiveRouteFields';
import { AdvancedProtectionFields } from './AdvancedProtectionFields';
import { Layers, X, AlertCircle, ShieldAlert, Cpu } from 'lucide-react';
import { LIMIT_TYPE_HINT } from '../../utils/policyFormat';
import { KeyStrategySelector } from './KeyStrategySelector';

interface PolicyBuilderModalProps {
  isOpen: boolean;
  projectId: string;
  projectName: string;
  onClose: () => void;
  onPolicyCreated: (policy: Policy) => void;
  /** Account protection settings (registry and inherited mode); optional. */
  protectionSettings?: ProtectionSettings | null;
}

export const PolicyBuilderModal: React.FC<PolicyBuilderModalProps> = ({
  isOpen,
  projectId,
  projectName,
  onClose,
  onPolicyCreated,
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

  // Key Strategy & FailMode
  const [keyStrategy, setKeyStrategy] = useState<KeyStrategyConfig>({ type: 'IP' });
  const [failMode, setFailMode] = useState<FailMode>('FAIL_OPEN');
  const [protection, setProtection] = useState<PolicyProtection>({});

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);

    const payload: CreatePolicyRequest = {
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
      ...(isEmptyProtection(protection) ? {} : { protection }),
    };

    try {
      const created = await createPolicy(projectId, payload);
      onPolicyCreated(created);
      onClose();
    } catch (err: any) {
      setError(err.message || 'Failed to create rate limiting policy');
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
              <Layers className="w-4 h-4" />
            </div>
            <div>
              <h3 className="font-[family-name:var(--font-display)] uppercase text-lg font-bold tracking-wide text-[#f2efe9]">New policy</h3>
              <span className="text-[11px] text-[#ff5a36] font-mono">Project: {projectName}</span>
            </div>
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

        <form onSubmit={handleSubmit} className="flex flex-col gap-4 text-xs">
          {/* Policy Name & Endpoint */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="flex flex-col gap-1">
              <label className="field-label">Name</label>
              <input
                type="text"
                required
                placeholder="e.g. Checkout Strict Throttle"
                value={name}
                onChange={e => setName(e.target.value)}
                className="field font-sans"
              />
            </div>

            <div className="flex flex-col gap-1">
              <label className="field-label">Endpoint</label>
              <input
                type="text"
                required
                placeholder="e.g. /api/v1/payments/checkout"
                value={endpoint}
                onChange={e => setEndpoint(e.target.value)}
                className="field font-mono"
              />
            </div>
          </div>

          {/* Algorithm Choice */}
          <div className="flex flex-col gap-1.5 pt-1">
            <label className="field-label">Limit type</label>
            <div className="grid grid-cols-2 border border-white/[0.12]">
              <button
                type="button"
                onClick={() => setAlgorithmType('TOKEN_BUCKET')}
                className={`py-2.5 text-xs font-mono uppercase tracking-[0.1em] transition-colors ${
                  algorithmType === 'TOKEN_BUCKET'
                    ? 'bg-[#ef233c] text-[#060505] font-semibold'
                    : 'text-[#8f8a85] hover:text-[#f2efe9]'
                }`}
              >
                Rate + burst
              </button>
              <button
                type="button"
                onClick={() => setAlgorithmType('ANCHORED_WINDOW')}
                className={`py-2.5 text-xs font-mono uppercase tracking-[0.1em] transition-colors ${
                  algorithmType === 'ANCHORED_WINDOW'
                    ? 'bg-[#ef233c] text-[#060505] font-semibold'
                    : 'text-[#8f8a85] hover:text-[#f2efe9]'
                }`}
              >
                Fixed window
              </button>
            </div>
          </div>

          <p className="-mt-2 text-[11px] text-[#8f8a85]">
            {LIMIT_TYPE_HINT[algorithmType]}
          </p>

          {/* Algorithm Specific Parameters */}
          {algorithmType === 'TOKEN_BUCKET' ? (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 p-3 bg-[#080606] border border-white/[0.08]">
              <div className="flex flex-col gap-1">
                <label className="field-label">Burst size</label>
                <input
                  type="number"
                  min="1"
                  value={capacity}
                  onChange={e => setCapacity(parseInt(e.target.value) || 1)}
                  className="field font-mono"
                />
              </div>
              <div className="flex flex-col gap-1">
                <label className="field-label">Requests</label>
                <input
                  type="number"
                  min="1"
                  value={refillRate}
                  onChange={e => setRefillRate(parseInt(e.target.value) || 1)}
                  className="field font-mono"
                />
              </div>
              <div className="flex flex-col gap-1">
                <label className="field-label">Per (ms)</label>
                <input
                  type="number"
                  step="any"
                  min="1"
                  value={refillIntervalMs}
                  onChange={e => setRefillIntervalMs(parseInt(e.target.value) || 1000)}
                  className="field font-mono"
                />
              </div>
              <div className="flex flex-col gap-1">
                <label className="field-label">Idle expiry (ms)</label>
                <input
                  type="number"
                  step="any"
                  min="1"
                  value={ttlMs}
                  onChange={e => setTtlMs(parseInt(e.target.value) || 60000)}
                  className="field font-mono"
                />
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3 p-3 bg-[#080606] border border-white/[0.08]">
              <div className="flex flex-col gap-1">
                <label className="field-label">Requests</label>
                <input
                  type="number"
                  min="1"
                  value={windowLimit}
                  onChange={e => setWindowLimit(parseInt(e.target.value) || 1)}
                  className="field font-mono"
                />
              </div>
              <div className="flex flex-col gap-1">
                <label className="field-label">Window (ms)</label>
                <input
                  type="number"
                  step="any"
                  min="1"
                  value={windowMs}
                  onChange={e => setWindowMs(parseInt(e.target.value) || 60000)}
                  className="field font-mono"
                />
              </div>
            </div>
          )}

          {/* Key Strategy */}
          <KeyStrategySelector value={keyStrategy} onChange={setKeyStrategy} />

          <SensitiveRouteFields endpoint={endpoint} value={protection} onChange={setProtection} settings={protectionSettings} />
          <AdvancedProtectionFields value={protection} onChange={setProtection} settings={protectionSettings} />

          {/* Fail Mode */}
          <div className="flex flex-col gap-1.5">
            <label className="field-label">If a decision can’t be made</label>
            <div className="grid grid-cols-2 gap-2">
              <label
                onClick={() => setFailMode('FAIL_OPEN')}
                className={`flex items-start gap-2.5 p-2.5 border cursor-pointer transition-all ${
                  failMode === 'FAIL_OPEN'
                    ? 'bg-[#4edea3]/10 border-[#4edea3]/40 text-[#f2efe9]'
                    : 'bg-[#080606] border-white/[0.1] text-[#8f8a85]'
                }`}
              >
                <input
                  type="radio"
                  name="failMode"
                  checked={failMode === 'FAIL_OPEN'}
                  onChange={() => setFailMode('FAIL_OPEN')}
                  className="mt-0.5"
                />
                <div className="flex flex-col">
                  <span className="font-semibold text-xs text-[#4edea3]">Allow</span>
                  <span className="text-[10px] text-[#8f8a85]">Let requests through. Availability first.</span>
                </div>
              </label>

              <label
                onClick={() => setFailMode('FAIL_CLOSED')}
                className={`flex items-start gap-2.5 p-2.5 border cursor-pointer transition-all ${
                  failMode === 'FAIL_CLOSED'
                    ? 'bg-[#f43f5e]/10 border-[#f43f5e]/40 text-[#f2efe9]'
                    : 'bg-[#080606] border-white/[0.1] text-[#8f8a85]'
                }`}
              >
                <input
                  type="radio"
                  name="failMode"
                  checked={failMode === 'FAIL_CLOSED'}
                  onChange={() => setFailMode('FAIL_CLOSED')}
                  className="mt-0.5"
                />
                <div className="flex flex-col">
                  <span className="font-semibold text-xs text-[#f43f5e]">Block</span>
                  <span className="text-[10px] text-[#8f8a85]">Answer 429. Protection first.</span>
                </div>
              </label>
            </div>
          </div>

          {/* Submit */}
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
              disabled={loading || !name.trim() || !endpoint.trim()}
              className="px-5 py-2 bg-[#ef233c] hover:bg-[#ff3b52] press text-xs font-[family-name:var(--font-display)] font-bold uppercase tracking-[0.06em] text-[#060505] disabled:opacity-50"
            >
              {loading ? 'Creating…' : 'Create policy'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
