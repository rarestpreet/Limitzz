import React, { useState, useEffect } from 'react';
import { Policy } from '../../types/policy';
import { ApiKey } from '../../types/apiKey';
import { fetchApiKeys } from '../../api/apiKeys';
import { MAX_PAGE_SIZE } from '../../types/pagination';
import { 
  generateJavaScriptSnippet, 
  generateJavaSnippet, 
  generatePythonSnippet, 
  generateCurlSnippet, 
  SupportedLanguage 
} from '../../utils/codeSnippetGenerator';
import { formatKeyStrategyLabel } from '../../utils/keyStrategy';
import { 
  Code2, 
  X, 
  Copy, 
  Check, 
  Key, 
  Globe, 
  Layers, 
  Sparkles, 
  CheckCircle2, 
  FileCode2 
} from 'lucide-react';

interface PolicyCodeSnippetModalProps {
  isOpen: boolean;
  policy: Policy | null;
  projectName: string;
  onClose: () => void;
}

export const PolicyCodeSnippetModal: React.FC<PolicyCodeSnippetModalProps> = ({
  isOpen,
  policy,
  projectName,
  onClose,
}) => {
  const [selectedLanguage, setSelectedLanguage] = useState<SupportedLanguage>('javascript');
  const [copied, setCopied] = useState(false);
  const [apiKeys, setApiKeys] = useState<ApiKey[]>([]);
  const [selectedApiKey, setSelectedApiKey] = useState<string>('limitzz_your_api_key');
  const [customApiKey, setCustomApiKey] = useState<string>('');
  const [useCustomKey, setUseCustomKey] = useState<boolean>(false);

  // Default gateway host: check if in browser
  const defaultHost = typeof window !== 'undefined'
    ? `${window.location.protocol}//${window.location.hostname}:8081`
    : 'http://localhost:8081';

  const [hostUrl, setHostUrl] = useState<string>(defaultHost);

  // Load tenant's active API keys on mount/open
  useEffect(() => {
    if (isOpen) {
      fetchApiKeys({ status: 'ACTIVE', size: MAX_PAGE_SIZE })
        .then(page => {
          const activeKeys = page.content.filter(k => !k.isExpired);
          setApiKeys(activeKeys);
          if (activeKeys.length > 0) {
            // Mask or use prefix + truncated
            setSelectedApiKey(`${activeKeys[0].prefix}_YOUR_SECRET`);
          } else {
            setSelectedApiKey('limitzz_your_api_key');
          }
        })
        .catch(() => {
          // Fallback to placeholder
          setSelectedApiKey('limitzz_your_api_key');
        });
    }
  }, [isOpen]);

  if (!isOpen || !policy) return null;

  const effectiveApiKey = useCustomKey && customApiKey.trim()
    ? customApiKey.trim()
    : selectedApiKey;

  // Generate code dynamically based on current language and policy
  let snippetCode = '';
  switch (selectedLanguage) {
    case 'javascript':
      snippetCode = generateJavaScriptSnippet({ policy, hostUrl, apiKey: effectiveApiKey });
      break;
    case 'java':
      snippetCode = generateJavaSnippet({ policy, hostUrl, apiKey: effectiveApiKey });
      break;
    case 'python':
      snippetCode = generatePythonSnippet({ policy, hostUrl, apiKey: effectiveApiKey });
      break;
    case 'curl':
      snippetCode = generateCurlSnippet({ policy, hostUrl, apiKey: effectiveApiKey });
      break;
  }

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(snippetCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (err) {
      console.error('Failed to copy snippet', err);
    }
  };

  const strategyLabel = formatKeyStrategyLabel(policy.keyStrategy);
  const strategyType = policy.keyStrategy?.type || 'IP';
  const customFields = (policy.keyStrategy?.fields || policy.keyStrategy?.custom || []) as string[];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#060505]/85 backdrop-blur-md animate-in fade-in duration-200 overflow-y-auto">
      <div 
        className="w-full max-w-4xl sheet p-6 flex flex-col gap-5 my-8 max-h-[90vh]"
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between pb-4 border-b border-white/[0.08]">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 flex items-center justify-center bg-[#ef233c] text-[#060505] chamfer chamfer-sm">
              <Code2 className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="font-[family-name:var(--font-display)] uppercase text-lg font-bold tracking-wide text-[#f2efe9]">
                  Integration code
                </h3>
                <span className="stamp text-[#ff5a36]">
                  {strategyLabel}
                </span>
              </div>
              <div className="flex items-center gap-2 mt-0.5 text-xs text-[#8f8a85] font-mono">
                <span>Project: <strong className="text-[#f2efe9] font-sans">{projectName}</strong></span>
                <span>·</span>
                <span>Policy: <strong className="text-[#f2efe9] font-sans">{policy.name}</strong></span>
                <span>·</span>
                <span className="text-[#ff5a36]">{policy.endpoint}</span>
              </div>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-1.5 text-[#8f8a85] hover:text-[#f2efe9] hover:bg-white/[0.06] transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Configuration Bar (Host URL, API Key & Language Tabs) */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 p-4 border border-white/[0.1] text-xs">
          {/* Host URL input */}
          <div className="flex flex-col gap-1">
            <label className="field-label">
              Limitzz base URL
            </label>
            <input
              type="text"
              value={hostUrl}
              onChange={e => setHostUrl(e.target.value)}
              placeholder="http://localhost:8081"
              className="field font-mono"
            />
          </div>

          {/* API Key selector */}
          <div className="flex flex-col gap-1 md:col-span-2">
            <div className="flex items-center justify-between">
              <label className="field-label">
                API key
              </label>
              <button
                type="button"
                onClick={() => setUseCustomKey(!useCustomKey)}
                className="text-[10px] text-[#ff5a36] hover:underline font-mono"
              >
                {useCustomKey ? 'Pick one of my keys' : 'Paste a key'}
              </button>
            </div>

            {useCustomKey ? (
              <input
                type="text"
                value={customApiKey}
                onChange={e => setCustomApiKey(e.target.value)}
                placeholder="limitzz_..."
                className="field font-mono"
              />
            ) : (
              <select
                value={selectedApiKey}
                onChange={e => setSelectedApiKey(e.target.value)}
                className="field font-mono"
              >
                {apiKeys.length > 0 ? (
                  apiKeys.map(k => (
                    <option key={k.id} value={`${k.prefix}_YOUR_SECRET`}>
                      {k.name} ({k.prefix}…)
                    </option>
                  ))
                ) : (
                  <option value="limitzz_your_api_key">
                    Placeholder (limitzz_your_api_key)
                  </option>
                )}
              </select>
            )}
          </div>
        </div>

        {/* Language Tabs & Copy Button */}
        <div className="flex items-center justify-between">
          <div className="flex items-end overflow-x-auto">
            <button
              onClick={() => setSelectedLanguage('javascript')}
              className={`px-3 py-2 text-xs font-mono uppercase tracking-[0.08em] whitespace-nowrap transition-colors ${
                selectedLanguage === 'javascript'
                  ? 'text-[#f2efe9] border-b-2 border-[#ef233c]'
                  : 'text-[#77716c] hover:text-[#e5e1e4] border-b-2 border-transparent'
              }`}
            >
              Node.js
            </button>
            <button
              onClick={() => setSelectedLanguage('java')}
              className={`px-3 py-2 text-xs font-mono uppercase tracking-[0.08em] whitespace-nowrap transition-colors ${
                selectedLanguage === 'java'
                  ? 'text-[#f2efe9] border-b-2 border-[#ef233c]'
                  : 'text-[#77716c] hover:text-[#e5e1e4] border-b-2 border-transparent'
              }`}
            >
              Java
            </button>
            <button
              onClick={() => setSelectedLanguage('python')}
              className={`px-3 py-2 text-xs font-mono uppercase tracking-[0.08em] whitespace-nowrap transition-colors ${
                selectedLanguage === 'python'
                  ? 'text-[#f2efe9] border-b-2 border-[#ef233c]'
                  : 'text-[#77716c] hover:text-[#e5e1e4] border-b-2 border-transparent'
              }`}
            >
              Python
            </button>
            <button
              onClick={() => setSelectedLanguage('curl')}
              className={`px-3 py-2 text-xs font-mono uppercase tracking-[0.08em] whitespace-nowrap transition-colors ${
                selectedLanguage === 'curl'
                  ? 'text-[#f2efe9] border-b-2 border-[#ef233c]'
                  : 'text-[#77716c] hover:text-[#e5e1e4] border-b-2 border-transparent'
              }`}
            >
              cURL
            </button>
          </div>

          <button
            onClick={handleCopy}
            className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold font-mono transition-all border ${
              copied
                ? 'bg-[#4edea3]/20 text-[#4edea3] border-[#4edea3]/40'
                : 'text-[#f2efe9] border-white/[0.14] hover:border-white/30'
            }`}
          >
            {copied ? (
              <>
                <Check className="w-3.5 h-3.5 text-[#4edea3]" />
                <span>Copied</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5 text-[#ff5a36]" />
                <span>Copy</span>
              </>
            )}
          </button>
        </div>

        {/* Code Snippet Box */}
        <div className="relative bg-[#060505] border border-white/[0.1] shadow-[inset_3px_0_0_0_#ef233c] p-4 font-mono text-xs text-[#e5e1e4] overflow-auto max-h-[380px]">
          <pre className="leading-relaxed">
            <code>{snippetCode}</code>
          </pre>
        </div>

        {/* Key Strategy & Execution Overview Note */}
        <div className="p-3 bg-[#080606] border border-white/[0.08] flex items-center justify-between text-xs text-[#8f8a85]">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-[#4edea3] shrink-0" />
            <span>
              Call <code className="text-[#ff5a36]">POST /v1/check</code> before running your handler. Only continue on 200.
            </span>
          </div>
          <span className="text-[10px] font-mono text-[#77716c]">
            200 allowed · 429 limited
          </span>
        </div>
      </div>
    </div>
  );
};
