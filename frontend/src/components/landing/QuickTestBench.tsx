import React, { useState, useEffect } from 'react';
import { testRateLimitDirect, trialRateLimitCheck, fetchDemoPolicies } from '../../api/gateway';
import { createApiKey } from '../../api/apiKeys';
import { fetchPolicies } from '../../api/policies';
import { MAX_PAGE_SIZE } from '../../types/pagination';
import { DecisionResult, TestRateLimitRequest, TrialRateLimitRequest } from '../../types/gateway';
import { Policy } from '../../types/policy';
import { useAuth } from '../../context/AuthContext';
import { usePlanLimits } from '../../hooks/usePlanLimits';
import { CopyButton } from '../ui/CopyButton';
import { describeReason } from '../../utils/protection';
import { useCountdown } from '../../hooks/useTimers';
import { SectionHead } from '../fx/SectionHead';
import {
  Play,
  Zap,
  RotateCcw,
  Flame,
  CheckCircle,
  Clock,
  Key,
  Globe,
  Lock,
  Unlock,
  Info,
  HelpCircle,
  AlertCircle,
  X,
  Trash2,
} from 'lucide-react';
import { LIMIT_TYPE_LABEL, summarizeLimit } from '../../utils/policyFormat';

interface QuickTestBenchProps {
  onOpenAuth?: (tab?: 'login' | 'register') => void;
}

interface BatchSummary {
  runType: '1 Request' | 'Burst' | 'Concurrent';
  totalReqMade: number;
  reqAllowed: number;
  reqDenied: number;
  avgLatencyMs: number;
  timestamp: string;
}

export interface BatchItemResult {
  id: string;
  index: number;
  status: 'PENDING' | 'SUCCESS' | 'ERROR';
  decision?: 'ALLOW' | 'DENY';
  remaining?: number;
  latencyMs?: number;
  bucketKey: string;
  timestamp?: string;
  decisionId?: string;
  reasons?: string[];
  /** Effective limit (X-RateLimit-Limit) when the response carried one. */
  limit?: number;
  /** Demo refusal message that is not the policy limit (abuse protection or shedding). */
  notice?: string;
}

export interface TestBatchRun {
  id: string;
  runType: '1 Request' | 'Burst' | 'Concurrent';
  total: number;
  allowed: number;
  denied: number;
  timestamp: string;
  results: BatchItemResult[];
}

// Hover tooltip for field labels
const ParamTooltip: React.FC<{ title: string; desc: string }> = ({ title, desc }) => {
  return (
    <span className="group relative inline-flex items-center ml-1.5 cursor-help normal-case tracking-normal">
      <Info className="w-3 h-3 text-[#77716c] group-hover:text-[#ff5a36] transition-colors" />
      <span className="absolute left-1/2 -translate-x-1/2 bottom-full mb-2 hidden group-hover:flex flex-col w-60 p-2.5 bg-[#0a0808] border border-white/[0.18] text-[11px] shadow-[6px_6px_0_0_rgba(0,0,0,0.85)] z-30 pointer-events-none font-sans">
        <span className="font-semibold text-[#f2efe9] mb-0.5">{title}</span>
        <span className="text-[#8f8a85] leading-snug">{desc}</span>
      </span>
    </span>
  );
};

// Pending indicator for in-flight rows
const PendingTicks: React.FC = () => (
  <span className="flex items-center gap-1" aria-label="pending">
    <span className="w-1 h-3 bg-[#ff5a36] animate-pulse [animation-delay:-0.3s]" />
    <span className="w-1 h-3 bg-[#ff5a36] animate-pulse [animation-delay:-0.15s]" />
    <span className="w-1 h-3 bg-[#ff5a36] animate-pulse" />
  </span>
);

// Why test keys expire after 10 minutes
const WhyShortExpiry: React.FC = () => {
  return (
    <div className="group relative inline-flex items-center cursor-help">
      <HelpCircle className="w-3.5 h-3.5 text-[#8f8a85] group-hover:text-[#ff5a36] transition-colors" />
      <div className="absolute right-0 top-full mt-2 hidden group-hover:flex flex-col w-72 p-3 bg-[#0a0808] border border-white/[0.18] text-[11px] shadow-[6px_6px_0_0_rgba(0,0,0,0.85)] z-40 pointer-events-none text-left">
        <span className="font-semibold text-[#f2efe9] mb-1.5">Why does the test key expire in 10 minutes?</span>
        <ul className="text-[#8f8a85] space-y-1.5 leading-normal list-disc pl-3">
          <li>A leaked test key (screenshots, recordings) is useless after 10 minutes.</li>
          <li>It cleans itself up, so it doesn’t clutter your key list.</li>
          <li>For real integrations, create a long-lived key in Key Studio.</li>
        </ul>
      </div>
    </div>
  );
};

const NUMBERED = 'font-mono text-[10px] text-[#ef233c] mr-2';

export const QuickTestBench: React.FC<QuickTestBenchProps> = ({ onOpenAuth }) => {
  const { isAuthenticated, user } = useAuth();
  const guestChecks = usePlanLimits().guestLifetimeChecks.toLocaleString('en-US');
  // Free demo checks left for this visitor, reported by the server after each check
  const [guestLeft, setGuestLeft] = useState<number | null>(null);
  const [testMode, setTestMode] = useState<'free' | 'trial'>('free');
  const [trialApiKey, setTrialApiKey] = useState<string>('');

  // Pre-seeded DB Policies & Customer DB Policies
  const [demoPolicies, setDemoPolicies] = useState<Policy[]>([]);
  const [userPolicies, setUserPolicies] = useState<Policy[]>([]);
  const [selectedPolicyId, setSelectedPolicyId] = useState<string>('');
  const [isLoadingPolicies, setIsLoadingPolicies] = useState<boolean>(false);

  // Key Scope Breakdown Inputs (Structured Key Definition)
  const [scopeUserId, setScopeUserId] = useState<string>('user_42');
  const [scopeClientIp, setScopeClientIp] = useState<string>('192.168.1.1');
  const [scopeEndpoint, setScopeEndpoint] = useState<string>('/demo/token-bucket');
  const [customKeyOverride, setCustomKeyOverride] = useState<boolean>(false);
  const [manualBucketKey, setManualBucketKey] = useState<string>('');

  // Algorithm Parameters (inspected from DB Policy or customized)
  const [algorithmType, setAlgorithmType] = useState<'TOKEN_BUCKET' | 'ANCHORED_WINDOW'>('TOKEN_BUCKET');
  const [capacity, setCapacity] = useState<number>(5);
  const [refillRate, setRefillRate] = useState<number>(1);
  const [refillIntervalMs, setRefillIntervalMs] = useState<number>(1000);
  const [windowMs, setWindowMs] = useState<number>(60000);
  const [windowLimit, setWindowLimit] = useState<number>(10);

  // Request Batch Count Configuration (configurable for checking concurrency)
  const [requestCount, setRequestCount] = useState<number>(10);

  // User-decided Fail-Safe Action when Redis/backend services are down
  const [failMode, setFailMode] = useState<'FAIL_CLOSED' | 'FAIL_OPEN'>('FAIL_CLOSED');

  // Execution & Results State
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [batchSummary, setBatchSummary] = useState<BatchSummary | null>(null);
  const [testBatches, setTestBatches] = useState<TestBatchRun[]>([]);
  const [autoClearBuffer, setAutoClearBuffer] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  // Demo refusal that is not the policy limit (abuse protection or shedding), with its retry countdown
  const [demoNotice, setDemoNotice] = useState<{ text: string; until: number | null; busy: boolean } | null>(null);
  const noticeSecondsLeft = useCountdown(demoNotice?.until ?? null);

  // Ephemeral key generation state
  const [isGeneratingKey, setIsGeneratingKey] = useState<boolean>(false);
  const [ephemeralKeyFeedback, setEphemeralKeyFeedback] = useState<string | null>(null);

  // Short TTL Popup for Auth/Key Required Notifications
  const [authPopup, setAuthPopup] = useState<{ message: string; ttlSeconds: number } | null>(null);

  // Load Demo Policies from DB on mount
  useEffect(() => {
    async function loadDemoPolicies() {
      try {
        setIsLoadingPolicies(true);
        const policies = await fetchDemoPolicies();
        if (policies && policies.length > 0) {
          setDemoPolicies(policies);
          // Auto-select first pre-seeded policy
          applyPolicySelection(policies[0]);
        }
      } catch (err) {
        console.warn('Could not fetch demo policies from backend:', err);
      } finally {
        setIsLoadingPolicies(false);
      }
    }
    loadDemoPolicies();
  }, []);

  // Load User Policies if logged in
  useEffect(() => {
    if (!isAuthenticated) {
      setUserPolicies([]);
      return;
    }
    async function loadUserPolicies() {
      try {
        // One request across all projects; only active policies are worth testing
        const page = await fetchPolicies({ status: 'ACTIVE', size: MAX_PAGE_SIZE, sort: 'name,asc' });
        setUserPolicies(page.content);
      } catch (err) {
        console.warn('Could not fetch user policies:', err);
      }
    }
    loadUserPolicies();
  }, [isAuthenticated]);

  const applyPolicySelection = (pol: Policy) => {
    setSelectedPolicyId(pol.id);
    setScopeEndpoint(pol.endpoint);
    setAlgorithmType(pol.algorithmType);
    if (pol.algorithmType === 'TOKEN_BUCKET') {
      const cfg = pol.algorithmConfig as any;
      setCapacity(cfg?.capacity || 5);
      setRefillRate(cfg?.refillRate || 1);
      setRefillIntervalMs(cfg?.refillIntervalMs || 1000);
    } else {
      const cfg = pol.algorithmConfig as any;
      setWindowLimit(cfg?.limit || 10);
      setWindowMs(cfg?.windowMs || 60000);
    }
  };

  const handlePolicyChange = (polId: string) => {
    const pol = [...demoPolicies, ...userPolicies].find(p => p.id === polId);
    if (pol) {
      applyPolicySelection(pol);
    }
  };

  // Auto-dismiss short-TTL auth popup
  useEffect(() => {
    if (!authPopup) return;
    const timer = setTimeout(() => {
      setAuthPopup(null);
    }, 5000);
    return () => clearTimeout(timer);
  }, [authPopup]);

  const showAuthNotification = (message: string) => {
    setAuthPopup({ message, ttlSeconds: 5 });
  };

  const handleGenerateEphemeralKey = async () => {
    if (!isAuthenticated) {
      showAuthNotification("Sign in (it's free) to create a 10-minute test key.");
      if (onOpenAuth) onOpenAuth('register');
      return;
    }

    setIsGeneratingKey(true);
    setErrorMessage(null);
    try {
      const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();
      const resp = await createApiKey({
        name: `Test key (10 min)`,
        expiresAt,
      });

      setTrialApiKey(resp.rawKey || '');
      setEphemeralKeyFeedback("Test key created and filled in. It expires in 10 minutes.");
      setTimeout(() => setEphemeralKeyFeedback(null), 4000);
    } catch (err: any) {
      setErrorMessage(err.message || "Could not create a test key.");
    } finally {
      setIsGeneratingKey(false);
    }
  };

  // Resolved Bucket Key: Structured user:ip:endpoint format or manual override
  const resolvedBucketKey = customKeyOverride && manualBucketKey.trim()
    ? manualBucketKey.trim()
    : `user:${scopeUserId || 'anon'}:ip:${scopeClientIp || '127.0.0.1'}:endpoint:${scopeEndpoint || '/check'}`;

  const executeRateLimitCall = async (): Promise<DecisionResult> => {
    if (testMode === 'trial') {
      const payload: TrialRateLimitRequest = {
        policyId: selectedPolicyId || undefined,
        endpoint: scopeEndpoint,
        userId: scopeUserId,
        clientIp: scopeClientIp,
        bucketKey: resolvedBucketKey,
        failMode,
      };
      return await trialRateLimitCheck(payload, {
        apiKey: trialApiKey?.trim() || undefined,
      });
    } else {
      const payload: TestRateLimitRequest = {
        policyId: selectedPolicyId || undefined,
        endpoint: scopeEndpoint,
        userId: scopeUserId,
        clientIp: scopeClientIp,
        bucketKey: resolvedBucketKey,
        failMode,
      };
      const result = await testRateLimitDirect(payload);
      if (result.notice) {
        setDemoNotice({
          text: result.notice,
          until: result.retryAfterSeconds ? Date.now() + result.retryAfterSeconds * 1000 : null,
          busy: Boolean(result.busy),
        });
      }
      const left = result.guestQuotaRemaining;
      if (left !== undefined) {
        // Concurrent runs can finish out of order; the budget only ever goes down
        setGuestLeft(prev => (prev === null ? left : Math.min(prev, left)));
      }
      return result;
    }
  };

  const validateTrialAuth = (): boolean => {
    if (testMode === 'trial' && !trialApiKey?.trim() && !isAuthenticated) {
      showAuthNotification("Paste an API key or create a 10-minute test key to run against your policies.");
      return false;
    }
    return true;
  };

  // Progressive Single Request Test
  const handleTestSingle = async () => {
    if (!validateTrialAuth()) return;

    setIsLoading(true);
    setErrorMessage(null);
    const batchId = `${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
    const pendingItem: BatchItemResult = {
      id: `${batchId}-0`,
      index: 1,
      status: 'PENDING',
      bucketKey: resolvedBucketKey,
    };
    const newBatch: TestBatchRun = {
      id: batchId,
      runType: '1 Request',
      total: 1,
      allowed: 0,
      denied: 0,
      timestamp: new Date().toLocaleTimeString(),
      results: [pendingItem],
    };

    if (autoClearBuffer) {
      setTestBatches([newBatch]);
    } else {
      setTestBatches(prev => [newBatch, ...prev.slice(0, 19)]);
    }

    try {
      const result = await executeRateLimitCall();
      const updatedItem: BatchItemResult = {
        id: `${batchId}-0`,
        index: 1,
        status: 'SUCCESS',
        decision: result.decision as 'ALLOW' | 'DENY',
        remaining: result.remaining,
        latencyMs: result.latencyMs,
        bucketKey: result.bucketKey || resolvedBucketKey,
        timestamp: result.timestamp,
        decisionId: result.decisionId,
        reasons: result.reasons,
        limit: result.limit,
        notice: result.notice,
      };
      const allowedCount = result.decision === 'ALLOW' ? 1 : 0;
      const deniedCount = result.decision !== 'ALLOW' ? 1 : 0;

      setTestBatches(prev => prev.map(b => b.id === batchId ? {
        ...b,
        allowed: allowedCount,
        denied: deniedCount,
        results: [updatedItem],
      } : b));

      setBatchSummary({
        runType: '1 Request',
        totalReqMade: 1,
        reqAllowed: allowedCount,
        reqDenied: deniedCount,
        avgLatencyMs: result.latencyMs || 0,
        timestamp: new Date().toLocaleTimeString(),
      });
    } catch (err: any) {
      const errorItem: BatchItemResult = {
        id: `${batchId}-0`,
        index: 1,
        status: 'ERROR',
        decision: 'DENY',
        remaining: 0,
        latencyMs: 0,
        bucketKey: resolvedBucketKey,
        timestamp: new Date().toISOString(),
      };
      setTestBatches(prev => prev.map(b => b.id === batchId ? {
        ...b,
        denied: 1,
        results: [errorItem],
      } : b));

      if (err.isAuthError || err.status === 401) {
        showAuthNotification(err.message || "That API key is missing, expired or inactive.");
      } else {
        setErrorMessage(err.message || 'Single request failed');
      }
    } finally {
      setIsLoading(false);
    }
  };

  // Progressive Burst Execution (Sequentially Dispatches with Real-time Row Updates)
  const handleBurstTest = async () => {
    if (!validateTrialAuth()) return;

    const maxAllowedCount = testMode === 'trial' ? 500 : 50;
    const count = Math.max(1, Math.min(requestCount || 10, maxAllowedCount));
    setIsLoading(true);
    setErrorMessage(null);

    const batchId = `${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
    const initialItems: BatchItemResult[] = Array.from({ length: count }, (_, i) => ({
      id: `${batchId}-${i}`,
      index: i + 1,
      status: 'PENDING',
      bucketKey: resolvedBucketKey,
    }));

    const newBatch: TestBatchRun = {
      id: batchId,
      runType: 'Burst',
      total: count,
      allowed: 0,
      denied: 0,
      timestamp: new Date().toLocaleTimeString(),
      results: initialItems,
    };

    if (autoClearBuffer) {
      setTestBatches([newBatch]);
    } else {
      setTestBatches(prev => [newBatch, ...prev.slice(0, 19)]);
    }

    let allowedAcc = 0;
    let deniedAcc = 0;
    let totalLatencyAcc = 0;

    try {
      for (let i = 0; i < count; i++) {
        try {
          const res = await executeRateLimitCall();
          const isAllowed = res.decision === 'ALLOW';
          if (isAllowed) allowedAcc++;
          else deniedAcc++;
          totalLatencyAcc += res.latencyMs || 0;

          setTestBatches(prev => prev.map(b => {
            if (b.id !== batchId) return b;
            const updated = [...b.results];
            updated[i] = {
              id: `${batchId}-${i}`,
              index: i + 1,
              status: 'SUCCESS',
              decision: res.decision as 'ALLOW' | 'DENY',
              remaining: res.remaining,
              latencyMs: res.latencyMs,
              bucketKey: res.bucketKey || resolvedBucketKey,
              timestamp: res.timestamp,
              decisionId: res.decisionId,
              reasons: res.reasons,
              limit: res.limit,
              notice: res.notice,
            };
            return {
              ...b,
              allowed: allowedAcc,
              denied: deniedAcc,
              results: updated,
            };
          }));

          setBatchSummary({
            runType: 'Burst',
            totalReqMade: i + 1,
            reqAllowed: allowedAcc,
            reqDenied: deniedAcc,
            avgLatencyMs: Math.round((totalLatencyAcc / (i + 1)) * 100) / 100,
            timestamp: new Date().toLocaleTimeString(),
          });
        } catch (callErr: any) {
          deniedAcc++;
          setTestBatches(prev => prev.map(b => {
            if (b.id !== batchId) return b;
            const updated = [...b.results];
            updated[i] = {
              id: `${batchId}-${i}`,
              index: i + 1,
              status: 'ERROR',
              decision: 'DENY',
              remaining: 0,
              latencyMs: 0,
              bucketKey: resolvedBucketKey,
              timestamp: new Date().toISOString(),
            };
            return {
              ...b,
              denied: deniedAcc,
              results: updated,
            };
          }));
          if (callErr.isAuthError || callErr.status === 401) {
            showAuthNotification(callErr.message || "That API key is missing, expired or inactive.");
            break;
          }
          if (callErr.isQuotaError) {
            setErrorMessage(callErr.message);
            break;
          }
        }

        if (i < count - 1) {
          await new Promise(r => setTimeout(r, 60));
        }
      }
    } catch (err: any) {
      setErrorMessage(err.message || 'Burst execution interrupted');
    } finally {
      setIsLoading(false);
    }
  };

  // Progressive Concurrent Execution (Dispatches All Concurrently with Individual Row Streaming)
  const handleConcurrentTest = async () => {
    if (!validateTrialAuth()) return;

    const maxAllowedCount = testMode === 'trial' ? 500 : 50;
    const count = Math.max(1, Math.min(requestCount || 10, maxAllowedCount));
    setIsLoading(true);
    setErrorMessage(null);

    const batchId = `${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
    const initialItems: BatchItemResult[] = Array.from({ length: count }, (_, i) => ({
      id: `${batchId}-${i}`,
      index: i + 1,
      status: 'PENDING',
      bucketKey: resolvedBucketKey,
    }));

    const newBatch: TestBatchRun = {
      id: batchId,
      runType: 'Concurrent',
      total: count,
      allowed: 0,
      denied: 0,
      timestamp: new Date().toLocaleTimeString(),
      results: initialItems,
    };

    if (autoClearBuffer) {
      setTestBatches([newBatch]);
    } else {
      setTestBatches(prev => [newBatch, ...prev.slice(0, 19)]);
    }

    let allowedAcc = 0;
    let deniedAcc = 0;
    let totalLatencyAcc = 0;
    let completedAcc = 0;

    const promises = Array.from({ length: count }, async (_, i) => {
      try {
        const res = await executeRateLimitCall();
        const isAllowed = res.decision === 'ALLOW';
        if (isAllowed) allowedAcc++;
        else deniedAcc++;
        totalLatencyAcc += res.latencyMs || 0;
        completedAcc++;

        setTestBatches(prev => prev.map(b => {
          if (b.id !== batchId) return b;
          const updated = [...b.results];
          updated[i] = {
            id: `${batchId}-${i}`,
            index: i + 1,
            status: 'SUCCESS',
            decision: res.decision as 'ALLOW' | 'DENY',
            remaining: res.remaining,
            latencyMs: res.latencyMs,
            bucketKey: res.bucketKey || resolvedBucketKey,
            timestamp: res.timestamp,
            decisionId: res.decisionId,
            reasons: res.reasons,
            limit: res.limit,
            notice: res.notice,
          };
          return {
            ...b,
            allowed: allowedAcc,
            denied: deniedAcc,
            results: updated,
          };
        }));

        setBatchSummary({
          runType: 'Concurrent',
          totalReqMade: completedAcc,
          reqAllowed: allowedAcc,
          reqDenied: deniedAcc,
          avgLatencyMs: Math.round((totalLatencyAcc / completedAcc) * 100) / 100,
          timestamp: new Date().toLocaleTimeString(),
        });
        return res;
      } catch (err: any) {
        deniedAcc++;
        completedAcc++;
        setTestBatches(prev => prev.map(b => {
          if (b.id !== batchId) return b;
          const updated = [...b.results];
          updated[i] = {
            id: `${batchId}-${i}`,
            index: i + 1,
            status: 'ERROR',
            decision: 'DENY',
            remaining: 0,
            latencyMs: 0,
            bucketKey: resolvedBucketKey,
            timestamp: new Date().toISOString(),
          };
          return {
            ...b,
            denied: deniedAcc,
            results: updated,
          };
        }));
        if (err.isAuthError || err.status === 401) {
          showAuthNotification(err.message || "That API key is missing, expired or inactive.");
        } else if (err.isQuotaError) {
          setErrorMessage(err.message);
        }
        throw err;
      }
    });

    try {
      await Promise.allSettled(promises);
    } catch (err: any) {
      setErrorMessage(err.message || 'Concurrent execution interrupted');
    } finally {
      setIsLoading(false);
    }
  };

  const handleResetKey = () => {
    const newRandomId = Math.floor(1000 + Math.random() * 9000);
    setScopeUserId(`user_${newRandomId}`);
    setErrorMessage(null);
  };

  const canRun = !(testMode === 'trial' && !trialApiKey?.trim() && !isAuthenticated);
  const selectedPolicy = [...demoPolicies, ...userPolicies].find(p => p.id === selectedPolicyId);
  const limitSummary = selectedPolicy
    ? summarizeLimit(selectedPolicy)
    : summarizeLimit({
        algorithmType,
        algorithmConfig:
          algorithmType === 'TOKEN_BUCKET'
            ? { capacity, refillRate, refillIntervalMs, ttlMs: 60000 }
            : { limit: windowLimit, windowMs },
      });
  const pct = (n: number) => (batchSummary && batchSummary.totalReqMade > 0 ? Math.round((n / batchSummary.totalReqMade) * 100) : 0);

  return (
    <section id="quick-test-section" className="w-full py-24 px-4 sm:px-6 lg:px-8 max-w-site mx-auto relative">
      {/* Auth / key-required toast */}
      {authPopup && (
        <div className="fixed top-20 right-4 sm:right-6 z-50 max-w-sm w-[calc(100%-2rem)] p-4 sheet flex items-start gap-3 animate-in fade-in slide-in-from-top-4 duration-200">
          <AlertCircle className="w-4 h-4 text-[#ef233c] shrink-0 mt-0.5" />
          <div className="flex-1 text-xs">
            <p className="font-[family-name:var(--font-display)] uppercase font-bold text-sm text-[#f2efe9] mb-1">Key required</p>
            <p className="text-[#c9c4bd] leading-relaxed mb-3">{authPopup.message}</p>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={handleGenerateEphemeralKey}
                disabled={isGeneratingKey}
                className="px-3 py-1.5 bg-[#ef233c] hover:bg-[#ff3b52] press text-[#060505] font-[family-name:var(--font-display)] font-bold uppercase tracking-[0.06em] text-[11px]"
              >
                {isAuthenticated ? 'Create test key' : 'Sign in'}
              </button>
              <button type="button" onClick={() => setAuthPopup(null)} className="text-[11px] text-[#8f8a85] hover:text-[#f2efe9]">
                Dismiss
              </button>
            </div>
          </div>
          <button type="button" onClick={() => setAuthPopup(null)} className="text-[#77716c] hover:text-[#f2efe9]">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Header & modes */}
      <div className="flex flex-col gap-4 mb-8">
        <SectionHead
          index="02"
          label="Test console"
          jp="試験"
          title="Throw traffic at it."
          aside={
            <span className="font-mono text-[11px] text-[#77716c] uppercase tracking-[0.18em] pb-1">
              {testMode === 'free' ? 'Demo · no sign-in' : 'Your policies · API key'}
            </span>
          }
        />
        <p className="text-sm text-[#8f8a85] max-w-3xl">
          {testMode === 'free'
            ? `Fire requests at a sample policy and watch which ones get through. No account needed. Each device gets ${guestChecks} free checks (counted with a signed visitor cookie and a hashed, low-detail device summary).`
            : 'Run the same tests against your own policies, authenticated with an API key, exactly like your backend would.'}
        </p>

        <div className="flex flex-col lg:flex-row lg:items-end lg:justify-between gap-3 pt-2 border-b border-white/[0.12]">
          <div className="flex items-end gap-1 -mb-px" role="tablist">
            {([
              { mode: 'free', label: 'Demo', icon: Globe },
              { mode: 'trial', label: 'Your policies', icon: Key },
            ] as const).map(tab => {
              const Icon = tab.icon;
              const active = testMode === tab.mode;
              return (
                <button
                  key={tab.mode}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => {
                    setTestMode(tab.mode);
                    setErrorMessage(null);
                    if (tab.mode === 'free') {
                      if (requestCount > 50) setRequestCount(10);
                      if (capacity > 200) setCapacity(10);
                      if (refillRate > 50) setRefillRate(2);
                      if (windowLimit > 500) setWindowLimit(20);
                    } else {
                      if (requestCount < 10) setRequestCount(50);
                      if (capacity < 20) setCapacity(100);
                      if (refillRate < 5) setRefillRate(20);
                    }
                  }}
                  className={`flex items-center gap-2 px-4 py-3 text-xs font-mono uppercase tracking-[0.12em] border-b-2 transition-colors ${
                    active ? 'border-[#ef233c] text-[#f2efe9]' : 'border-transparent text-[#77716c] hover:text-[#e5e1e4]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {tab.label}
                </button>
              );
            })}
          </div>

          <span className="pb-3 text-[11px] font-mono text-[#77716c]">
            {testMode === 'trial' ? 'Up to 500 requests per run' : `Up to 50 requests per run · ${guestLeft !== null ? `${guestLeft.toLocaleString('en-US')} free checks left` : `${guestChecks} checks per device`}`}
          </span>
        </div>
      </div>

      {/* API key bar (your-policies mode) */}
      {testMode === 'trial' && (
        <div className="mb-6 panel">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 px-5 py-4 border-b border-white/[0.08]">
            <div className="flex items-center gap-3">
              {isAuthenticated || trialApiKey?.trim() ? (
                <Lock className="w-4 h-4 text-[#4edea3]" />
              ) : (
                <Unlock className="w-4 h-4 text-[#ff5a36]" />
              )}
              <div>
                <p className="text-sm font-semibold text-[#f2efe9]">
                  {trialApiKey?.trim()
                    ? 'Using the API key below'
                    : isAuthenticated
                      ? `Signed in as ${user?.email || 'you'}`
                      : 'An API key is required'}
                </p>
                <p className="text-[11px] text-[#8f8a85] mt-0.5">Checks in this mode count against the key’s daily and lifetime quota.</p>
              </div>
            </div>

            <div className="flex items-center gap-3 self-start md:self-auto">
              <button
                type="button"
                onClick={handleGenerateEphemeralKey}
                disabled={isGeneratingKey}
                className="flex items-center gap-2 px-3 py-2 border border-[#ff5a36]/40 hover:border-[#ff5a36] text-[#ff5a36] font-mono text-[11px] uppercase tracking-[0.08em] transition-colors disabled:opacity-50"
              >
                <Clock className="w-3.5 h-3.5" />
                {isGeneratingKey ? 'Creating…' : 'Create 10-minute test key'}
              </button>
              <WhyShortExpiry />
            </div>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 px-5 py-4">
            <div className="relative flex-1">
              <Key className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-[#77716c] pointer-events-none" />
              <input
                type="text"
                placeholder={isAuthenticated ? 'Paste an API key, or leave empty to use your session' : 'Paste your API key (limitzz_…)'}
                value={trialApiKey}
                onChange={e => setTrialApiKey(e.target.value)}
                className="field font-mono !pl-9"
              />
            </div>
            {trialApiKey && (
              <button
                type="button"
                onClick={() => setTrialApiKey('')}
                className="px-3 py-2 border border-white/[0.14] hover:border-white/30 text-[#8f8a85] hover:text-[#f2efe9] text-xs font-mono"
              >
                Clear
              </button>
            )}
          </div>

          {ephemeralKeyFeedback && (
            <div className="px-5 pb-4 -mt-1 text-[11px] font-mono text-[#4edea3] flex items-center gap-1.5 animate-in fade-in duration-200">
              <CheckCircle className="w-3.5 h-3.5" />
              <span>{ephemeralKeyFeedback}</span>
            </div>
          )}
        </div>
      )}

      {demoNotice && (
        <div className="mb-6 p-3 border-l-2 border-[#ff5a36] bg-[#ff5a36]/10 text-xs text-[#ffe1d6] font-mono flex items-center justify-between gap-3" role="status">
          <span>
            {demoNotice.busy ? 'Busy: ' : ''}
            {demoNotice.text}
            {noticeSecondsLeft > 0 ? ` Retry in ${noticeSecondsLeft} s.` : demoNotice.until ? ' You can retry now.' : ''}
          </span>
          <button onClick={() => setDemoNotice(null)} className="text-[#ff5a36] hover:opacity-80 shrink-0" aria-label="Dismiss">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {errorMessage && (
        <div className="mb-6 p-3 border-l-2 border-[#f43f5e] bg-[#93000a]/15 text-xs text-[#ffdad6] font-mono flex items-center justify-between gap-3">
          <span>{errorMessage}</span>
          <button onClick={() => setErrorMessage(null)} className="text-[#f43f5e] hover:opacity-80 shrink-0">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Left: configuration sheet */}
        <div className="lg:col-span-5 panel panel-accent self-start">
          {/* 01 Policy */}
          <div className="p-5 border-b border-white/[0.08] flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <label className="field-label flex items-center">
                <span className={NUMBERED}>01</span>Policy
                <ParamTooltip
                  title="Which policy to test"
                  desc="Demo mode uses sample policies. In “Your policies” mode you can also pick any policy from your projects."
                />
              </label>
              {isLoadingPolicies && <span className="text-[10px] text-[#ff5a36] font-mono animate-pulse">Loading…</span>}
            </div>

            <select value={selectedPolicyId} onChange={e => handlePolicyChange(e.target.value)} className="field font-mono">
              <optgroup label="Sample policies">
                {demoPolicies.map(pol => (
                  <option key={pol.id} value={pol.id}>
                    {pol.name} · {pol.endpoint}
                  </option>
                ))}
              </optgroup>

              {testMode === 'trial' && userPolicies.length > 0 && (
                <optgroup label="Your policies">
                  {userPolicies.map(pol => (
                    <option key={pol.id} value={pol.id}>
                      {pol.name} · {pol.endpoint}
                    </option>
                  ))}
                </optgroup>
              )}
            </select>

            <div className="flex items-baseline justify-between gap-3 font-mono text-[11px]">
              <span className="text-[#f2efe9]">{limitSummary}</span>
              <span className="text-[#77716c]">{LIMIT_TYPE_LABEL[algorithmType]}</span>
            </div>

            {testMode === 'trial' && userPolicies.length === 0 && (
              <p className="text-[10.5px] text-[#77716c] font-mono">No policies in your projects yet. Using the samples.</p>
            )}
          </div>

          {/* 02 Caller */}
          <div className="p-5 border-b border-white/[0.08] flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <span className="field-label flex items-center">
                <span className={NUMBERED}>02</span>Caller
                <ParamTooltip
                  title="Who is calling"
                  desc="The same fields your backend sends with each check. Change the user or IP to see that each caller gets their own allowance."
                />
              </span>
              <button
                onClick={handleResetKey}
                title="Pick a new random user to start with a full allowance"
                className="flex items-center gap-1 text-[11px] font-mono text-[#8f8a85] hover:text-[#ff5a36] transition-colors"
              >
                <RotateCcw className="w-3 h-3" />
                New user
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <div className="flex flex-col gap-1">
                <label className="text-[10px] text-[#77716c] font-mono">userId</label>
                <input type="text" value={scopeUserId} onChange={e => setScopeUserId(e.target.value)} className="field font-mono" />
              </div>
              <div className="flex flex-col gap-1">
                <label className="text-[10px] text-[#77716c] font-mono">clientIp</label>
                <input type="text" value={scopeClientIp} onChange={e => setScopeClientIp(e.target.value)} className="field font-mono" />
              </div>
              <div className="flex flex-col gap-1">
                <label className="text-[10px] text-[#77716c] font-mono">endpoint</label>
                <input type="text" value={scopeEndpoint} onChange={e => setScopeEndpoint(e.target.value)} className="field font-mono" />
              </div>
            </div>
          </div>

          {/* 03 Requests per run */}
          <div className="p-5 border-b border-white/[0.08] flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <label className="field-label flex items-center">
                <span className={NUMBERED}>03</span>Requests per run
                <ParamTooltip title="Requests per run" desc="How many checks Burst and Concurrent send. Single always sends one." />
              </label>
              <span className="text-[11px] font-mono text-[#f2efe9] tabular-nums">{requestCount}</span>
            </div>

            <div className="flex items-center gap-2">
              <input
                type="number"
                min="1"
                max={testMode === 'trial' ? 500 : 50}
                value={requestCount}
                onChange={e => setRequestCount(Math.max(1, Math.min(testMode === 'trial' ? 500 : 50, parseInt(e.target.value) || 1)))}
                className="field font-mono !w-20"
              />
              <div className="flex flex-1 border-t border-l border-white/[0.1]">
                {(testMode === 'trial' ? [5, 10, 25, 50, 100] : [1, 5, 10, 20, 50]).map(val => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setRequestCount(val)}
                    className={`flex-1 py-2 text-[11px] font-mono border-r border-b border-white/[0.1] transition-colors ${
                      requestCount === val ? 'bg-[#ef233c] text-[#060505] font-bold' : 'text-[#8f8a85] hover:text-[#f2efe9] hover:bg-white/[0.03]'
                    }`}
                  >
                    {val}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* 04 If unavailable */}
          <div className="p-5 border-b border-white/[0.08] flex flex-col gap-2">
            <label className="field-label flex items-center">
              <span className={NUMBERED}>04</span>If a decision can’t be made
              <ParamTooltip
                title="Outage behaviour"
                desc="On the rare occasion Limitzz can’t decide, either block the request (safer) or let it through (keeps your API up)."
              />
            </label>
            <div className="grid grid-cols-2 border border-white/[0.12]">
              {([
                { mode: 'FAIL_CLOSED', label: 'Block', color: '#f43f5e' },
                { mode: 'FAIL_OPEN', label: 'Allow', color: '#4edea3' },
              ] as const).map(opt => (
                <button
                  key={opt.mode}
                  type="button"
                  onClick={() => setFailMode(opt.mode)}
                  className={`py-2 text-xs font-mono uppercase tracking-[0.08em] transition-colors ${
                    failMode === opt.mode ? 'font-bold' : 'text-[#77716c] hover:text-[#e5e1e4]'
                  }`}
                  style={failMode === opt.mode ? { color: opt.color, boxShadow: `inset 0 -2px 0 0 ${opt.color}`, background: `${opt.color}14` } : undefined}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Run */}
          <div className="p-5 flex flex-col gap-3">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <button
                onClick={handleTestSingle}
                disabled={isLoading || !canRun}
                className="flex items-center justify-center gap-2 py-3 px-3 bg-[#ef233c] hover:bg-[#ff3b52] press text-[#060505] font-[family-name:var(--font-display)] font-bold uppercase tracking-[0.06em] text-xs disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                Single
              </button>
              <button
                onClick={handleBurstTest}
                disabled={isLoading || !canRun}
                className="flex items-center justify-center gap-2 py-3 px-3 border border-white/[0.16] hover:border-[#ff5a36] text-[#f2efe9] font-[family-name:var(--font-display)] font-semibold uppercase tracking-[0.06em] text-xs transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <Flame className="w-3.5 h-3.5 text-[#ff5a36]" />
                Burst ×{requestCount}
              </button>
              <button
                onClick={handleConcurrentTest}
                disabled={isLoading || !canRun}
                className="flex items-center justify-center gap-2 py-3 px-3 border border-white/[0.16] hover:border-[#4edea3] text-[#f2efe9] font-[family-name:var(--font-display)] font-semibold uppercase tracking-[0.06em] text-xs transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <Zap className="w-3.5 h-3.5 text-[#4edea3]" />
                Parallel ×{requestCount}
              </button>
            </div>
            <p className="text-[10.5px] font-mono text-[#77716c]">
              Burst sends requests back to back. Parallel sends them all at once.
            </p>
            {!canRun && (
              <p className="text-[11px] text-[#ff5a36] font-mono">Add an API key above (or create a test key) to run.</p>
            )}
          </div>
        </div>

        {/* Right: results */}
        <div className="lg:col-span-7 flex flex-col gap-6">
          <div className="panel">
            <div className="flex items-center justify-between px-5 py-3 border-b border-white/[0.08]">
              <span className="field-label">Last run</span>
              {batchSummary && (
                <span className="font-mono text-[11px] text-[#8f8a85]">
                  {batchSummary.runType} · avg <span className="text-[#f2efe9]">{batchSummary.avgLatencyMs}ms</span>
                </span>
              )}
            </div>

            {batchSummary ? (
              <>
                <dl className="grid grid-cols-3 divide-x divide-white/[0.08]">
                  <div className="p-5">
                    <dt className="field-label">Sent</dt>
                    <dd className="mt-2 font-[family-name:var(--font-display)] text-4xl font-bold text-[#f2efe9] tabular-nums leading-none">
                      {batchSummary.totalReqMade}
                    </dd>
                  </div>
                  <div className="p-5">
                    <dt className="field-label !text-[#4edea3]">Allowed</dt>
                    <dd className="mt-2 font-[family-name:var(--font-display)] text-4xl font-bold text-[#4edea3] tabular-nums leading-none">
                      {batchSummary.reqAllowed}
                    </dd>
                    <dd className="mt-1 font-mono text-[10.5px] text-[#77716c]">{pct(batchSummary.reqAllowed)}%</dd>
                  </div>
                  <div className="p-5">
                    <dt className="field-label !text-[#f43f5e]">Blocked</dt>
                    <dd className="mt-2 font-[family-name:var(--font-display)] text-4xl font-bold text-[#f43f5e] tabular-nums leading-none">
                      {batchSummary.reqDenied}
                    </dd>
                    <dd className="mt-1 font-mono text-[10.5px] text-[#77716c]">{pct(batchSummary.reqDenied)}%</dd>
                  </div>
                </dl>
                <div className="flex h-1.5">
                  <div className="h-full bg-[#4edea3] transition-all duration-300" style={{ width: `${pct(batchSummary.reqAllowed)}%` }} />
                  <div className="h-full bg-[#f43f5e] transition-all duration-300" style={{ width: `${pct(batchSummary.reqDenied)}%` }} />
                </div>
              </>
            ) : (
              <div className="p-8 flex items-center gap-4">
                <span className="font-[family-name:var(--font-jp)] text-3xl text-[#ef233c]/70">静</span>
                <span className="text-xs font-mono text-[#77716c]">Nothing sent yet. Pick a policy and hit Single, Burst or Parallel.</span>
              </div>
            )}
          </div>

          {/* Request log: fills the remaining column height; rows scroll inside */}
          <div className="panel flex flex-col flex-1 min-h-[360px]">
            <div className="flex items-center justify-between px-5 py-3 border-b border-white/[0.08]">
              <span className="field-label">
                Log <span className="text-[#77716c]">({testBatches.reduce((acc, b) => acc + b.total, 0)})</span>
              </span>
              <div className="flex items-center gap-4">
                <label className="flex items-center gap-1.5 text-[11px] font-mono text-[#8f8a85] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={autoClearBuffer}
                    onChange={e => setAutoClearBuffer(e.target.checked)}
                    className="accent-[#ef233c]"
                  />
                  Clear on each run
                </label>
                {testBatches.length > 0 && (
                  <button
                    onClick={() => { setTestBatches([]); setBatchSummary(null); }}
                    className="flex items-center gap-1 text-[11px] font-mono text-[#8f8a85] hover:text-[#ff5a36] transition-colors"
                  >
                    <Trash2 className="w-3 h-3" />
                    Clear
                  </button>
                )}
              </div>
            </div>

            <div className="relative flex-1">
            {testBatches.length === 0 ? (
              <p className="absolute inset-0 px-5 py-8 text-xs text-[#77716c] font-mono caret">waiting for requests</p>
            ) : (
              <div className="absolute inset-0 overflow-y-auto overscroll-contain">
                {testBatches.map((batch, bIdx) => (
                  <div key={batch.id || bIdx} className="border-b border-white/[0.08] last:border-b-0">
                    <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-2 bg-white/[0.02] text-[11px] font-mono">
                      <span className="text-[#f2efe9]">
                        <span className="text-[#ef233c]">#{testBatches.length - bIdx}</span> {batch.runType} · {batch.total} req
                      </span>
                      <span className="flex items-center gap-2">
                        <span className="text-[#4edea3]">{batch.allowed} allowed</span>
                        <span className="text-[#f43f5e]">{batch.denied} blocked</span>
                        <span className="text-[#77716c]">{batch.timestamp}</span>
                      </span>
                    </div>

                    <ol>
                      {batch.results.map((ev, idx) => (
                        <li
                          key={ev.id || idx}
                          className="grid grid-cols-[40px_80px_1fr_auto] items-center gap-3 px-5 py-1.5 text-xs font-mono border-t border-white/[0.04]"
                        >
                          <span className="text-[10px] text-[#77716c] tabular-nums">{String(ev.index).padStart(3, '0')}</span>
                          {ev.status === 'PENDING' ? (
                            <span className="text-[10px] text-[#ff5a36]">…</span>
                          ) : ev.status === 'ERROR' ? (
                            <span className="stamp text-[#f43f5e] justify-self-start">Error</span>
                          ) : (
                            <span className={`stamp justify-self-start ${ev.decision === 'ALLOW' ? 'text-[#4edea3]' : 'text-[#f43f5e]'}`}>
                              {ev.decision === 'ALLOW' ? '200' : '429'}
                            </span>
                          )}
                          <span
                            className="text-[#8f8a85] truncate"
                            title={ev.reasons && ev.reasons.length > 0 ? ev.reasons.map(r => `${r}: ${describeReason(r)}`).join('\n') : undefined}
                          >
                            {ev.status === 'PENDING'
                              ? ''
                              : ev.status === 'ERROR'
                                ? 'request failed'
                                : ev.notice
                                  ? ev.notice
                                  : ev.decision === 'ALLOW' && ev.reasons?.some(r => r === 'TRAFFIC_ANOMALY' || r === 'RED_ZONE')
                                    ? `allowed, limit reduced${ev.limit ? ` to ${ev.limit}` : ''}`
                                    : ev.reasons && ev.reasons.length > 0
                                      ? ev.reasons.join(', ')
                                      : ev.decision === 'ALLOW' ? 'allowed' : 'limit reached'}
                          </span>
                          <span className="flex items-center gap-3 justify-self-end">
                            {ev.status === 'PENDING' ? (
                              <PendingTicks />
                            ) : (
                              <>
                                <span className="text-[#c9c4bd]" title="Requests left before this caller is limited">
                                  {ev.remaining ?? 0} left
                                </span>
                                <span className="text-[#77716c] w-14 text-right tabular-nums">{ev.latencyMs ?? 0}ms</span>
                                {ev.decisionId && (
                                  <CopyButton value={ev.decisionId} label={`Copy decision ID ${ev.decisionId}`} className="!px-1.5 !py-0.5" />
                                )}
                              </>
                            )}
                          </span>
                        </li>
                      ))}
                    </ol>
                  </div>
                ))}
              </div>
            )}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
