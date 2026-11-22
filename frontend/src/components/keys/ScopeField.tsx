import React from 'react';
import { ApiKeyScope } from '../../types/apiKey';

interface ScopeFieldProps {
  id: string;
  value: ApiKeyScope[];
  onChange: (scopes: ApiKeyScope[]) => void;
}

/** Every key can check requests; MANAGE additionally lets it create and edit projects and policies (SDKs). */
export const ScopeField: React.FC<ScopeFieldProps> = ({ id, value, onChange }) => {
  const manage = value.includes('MANAGE');
  return (
    <div className="flex flex-col gap-1.5">
      <span className="field-label">Permissions</span>
      <label className="flex items-start gap-2 text-xs text-[#8f8a85]">
        <input type="checkbox" checked disabled className="accent-[#ef233c] mt-0.5" />
        <span>Check requests (<span className="font-mono">/v1/check</span>, <span className="font-mono">/v1/feedback</span>)</span>
      </label>
      <label htmlFor={id} className="flex items-start gap-2 text-xs text-[#c9c4bd] cursor-pointer">
        <input
          id={id}
          type="checkbox"
          checked={manage}
          onChange={e => onChange(e.target.checked ? ['CHECK', 'MANAGE'] : ['CHECK'])}
          className="accent-[#ef233c] mt-0.5"
        />
        <span>
          Manage projects and policies (MANAGE)
          <span className="block text-[11px] text-[#77716c] leading-snug">
            For SDKs: create, read and update projects and policies, and create missing policies from checks
            (createIfNotExist). It cannot delete anything, change keys or account settings. Keep such keys on your
            servers and restrict them to your server IPs.
          </span>
        </span>
      </label>
    </div>
  );
};
