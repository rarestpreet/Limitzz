import React, { useState } from 'react';
import { Copy, Check, AlertTriangle, ShieldCheck, X } from 'lucide-react';
import { ApiKeyCreatedResponse } from '../../types/apiKey';

interface KeySecretModalProps {
  keyData: ApiKeyCreatedResponse | null;
  onClose: () => void;
}

export const KeySecretModal: React.FC<KeySecretModalProps> = ({ keyData, onClose }) => {
  const [copied, setCopied] = useState(false);

  if (!keyData) return null;

  const handleCopy = () => {
    navigator.clipboard.writeText(keyData.rawKey);
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#060505]/85 backdrop-blur-md animate-in fade-in duration-200">
      <div 
        className="w-full max-w-lg sheet p-6 flex flex-col gap-5 relative overflow-hidden"
        onClick={e => e.stopPropagation()}
      >

        <div className="flex items-start justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 flex items-center justify-center bg-[#ef233c] text-[#060505] chamfer chamfer-sm">
              <ShieldCheck className="w-6 h-6" />
            </div>
            <div className="flex flex-col">
              <h3 className="font-[family-name:var(--font-display)] uppercase text-lg font-bold tracking-wide text-[#f2efe9]">Key created</h3>
              <span className="text-xs text-[#8f8a85] font-mono">
                ID: {keyData.id ? keyData.id.slice(0, 12) : (keyData.prefix || keyData.name || 'Key')}...
              </span>
            </div>
          </div>
          <button
            onClick={onClose}
            className="text-[#8f8a85] hover:text-[#f2efe9] p-1 hover:bg-white/[0.06] transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Security Alert Warning */}
        <div className="p-3.5 border-l-2 border-[#ff5a36] bg-[#ff5a36]/[0.06] flex items-start gap-3 text-xs text-[#e5e1e4]">
          <AlertTriangle className="w-4 h-4 text-[#ff5a36] shrink-0 mt-0.5" />
          <p className="leading-relaxed">
            <strong className="font-semibold text-[#f2efe9]">Copy it now.</strong> This is the only time the full key is shown. If you lose it, revoke it and create a new one.
          </p>
        </div>

        {/* Raw Key Display Box */}
        <div className="flex flex-col gap-1.5">
          <label className="field-label">
            {keyData.name}
          </label>
          <div className="flex items-center justify-between p-3 bg-[#060505] border border-white/[0.12] font-mono text-xs text-[#4edea3] select-all break-all gap-3">
            <span>{keyData.rawKey}</span>
            <button
              onClick={handleCopy}
              className={`flex items-center gap-1 px-3 py-1.5 text-xs font-semibold shrink-0 transition-all ${
                copied
                  ? 'bg-[#4edea3] text-[#060505]'
                  : 'bg-[#ef233c] hover:bg-[#ff3b52] press text-[#060505] font-[family-name:var(--font-display)] uppercase tracking-[0.06em]'
              }`}
            >
              {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? 'Copied' : 'Copy'}</span>
            </button>
          </div>
        </div>

        {/* Key restrictions */}
        <dl className="grid grid-cols-2 border border-white/[0.1] divide-x divide-white/[0.1] text-xs">
          <div className="px-3 py-2.5">
            <dt className="field-label">Expires</dt>
            <dd className="mt-1 text-[#f2efe9]">
              {keyData.expiresAt
                ? new Date(keyData.expiresAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
                : 'Never'}
            </dd>
          </div>
          <div className="px-3 py-2.5 min-w-0">
            <dt className="field-label">Allowed server IPs</dt>
            <dd className="mt-1 font-mono text-[#f2efe9] break-words">{keyData.allowedIps || 'Any IP'}</dd>
          </div>
        </dl>

        {/* Action button */}
        <div className="pt-2 flex justify-end">
          <button
            onClick={onClose}
            className="px-5 py-2.5 border border-white/[0.14] hover:border-white/30 text-xs font-semibold text-[#f2efe9] transition-colors"
          >
            I've saved it
          </button>
        </div>
      </div>
    </div>
  );
};
