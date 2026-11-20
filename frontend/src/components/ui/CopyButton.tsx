import React, { useEffect, useRef, useState } from 'react';
import { Check, Copy } from 'lucide-react';

interface CopyButtonProps {
  value: string;
  /** Accessible name, e.g. "Copy project ID". */
  label: string;
  /** Show "Copy" / "Copied" text next to the icon. */
  showText?: boolean;
  className?: string;
}

/** Copies a value to the clipboard with the same "Copied" feedback as the integration-code modal. */
export const CopyButton: React.FC<CopyButtonProps> = ({ value, label, showText = false, className = '' }) => {
  const [copied, setCopied] = useState(false);
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  const copy = async (event: React.MouseEvent) => {
    event.stopPropagation();
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      // Clipboard API unavailable (insecure context): fall back to a hidden textarea
      const area = document.createElement('textarea');
      area.value = value;
      area.setAttribute('readonly', '');
      area.style.position = 'absolute';
      area.style.left = '-9999px';
      document.body.appendChild(area);
      area.select();
      document.execCommand('copy');
      document.body.removeChild(area);
    }
    setCopied(true);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setCopied(false), 2000);
  };

  return (
    <button
      type="button"
      onClick={copy}
      aria-label={copied ? `${label}: copied` : label}
      title={copied ? 'Copied' : label}
      className={`inline-flex items-center gap-1.5 shrink-0 px-2 py-1 text-[11px] font-mono font-semibold border transition-all ${
        copied
          ? 'bg-[#4edea3]/20 text-[#4edea3] border-[#4edea3]/40'
          : 'text-[#f2efe9] border-white/[0.14] hover:border-white/30'
      } ${className}`}
    >
      {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
      {showText && <span>{copied ? 'Copied' : 'Copy'}</span>}
    </button>
  );
};
