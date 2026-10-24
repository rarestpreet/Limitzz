import React, { useState } from 'react';
import { createApiKey } from '../../api/apiKeys';
import { ApiKeyCreatedResponse } from '../../types/apiKey';
import { Key, X, AlertCircle, Calendar } from 'lucide-react';

interface CreateKeyModalProps {
  isOpen: boolean;
  onClose: () => void;
  onKeyCreated: (key: ApiKeyCreatedResponse) => void;
}

export const CreateKeyModal: React.FC<CreateKeyModalProps> = ({
  isOpen,
  onClose,
  onKeyCreated,
}) => {
  const [name, setName] = useState('');
  const [expiresAt, setExpiresAt] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);

    try {
      const resp = await createApiKey({
        name,
        expiresAt: expiresAt ? new Date(expiresAt).toISOString() : null,
      });
      onKeyCreated(resp);
      setName('');
      setExpiresAt('');
      onClose();
    } catch (err: any) {
      setError(err.message || 'Failed to create API key');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#060505]/80 backdrop-blur-md animate-in fade-in duration-200">
      <div 
        className="w-full max-w-md sheet p-6 flex flex-col gap-4"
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

        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <label className="field-label">Name</label>
            <input
              type="text"
              required
              placeholder="e.g. checkout-service (prod)"
              value={name}
              onChange={e => setName(e.target.value)}
              className="field"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label className="field-label">Expiry date (optional)</label>
            <div className="relative">
              <input
                type="date"
                value={expiresAt}
                min={new Date().toISOString().split('T')[0]}
                onChange={e => setExpiresAt(e.target.value)}
                className="field [color-scheme:dark]"
              />
            </div>
            <span className="text-[11px] text-[#77716c]">
              Leave empty for a key that never expires. Your plan allows 2 active keys.
            </span>
          </div>

          <div className="pt-2 flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 border border-white/[0.14] hover:border-white/30 text-xs font-medium text-[#8f8a85] hover:text-[#f2efe9] transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={loading || !name.trim()}
              className="px-5 py-2 bg-[#ef233c] hover:bg-[#ff3b52] press text-xs font-[family-name:var(--font-display)] font-bold uppercase tracking-[0.06em] text-[#060505] disabled:opacity-50"
            >
              {loading ? 'Creating…' : 'Create key'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
