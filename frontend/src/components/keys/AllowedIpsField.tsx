import React from 'react';
import { IpListResult } from '../../utils/ipList';

interface AllowedIpsFieldProps {
  id: string;
  value: string;
  onChange: (value: string) => void;
  /** Parsed result of `value` (from parseIpList), owned by the parent so it can gate submission. */
  parsed: IpListResult;
}

/** Allowed server IPs input shared by the create and edit key forms. */
export const AllowedIpsField: React.FC<AllowedIpsFieldProps> = ({ id, value, onChange, parsed }) => (
  <div className="flex flex-col gap-1.5">
    <label className="field-label" htmlFor={id}>Allowed server IPs (optional)</label>
    <textarea
      id={id}
      rows={2}
      placeholder="e.g. 203.0.113.7, 198.51.100.0/24, 2001:db8::/32"
      value={value}
      onChange={e => onChange(e.target.value)}
      aria-invalid={parsed.invalid.length > 0}
      className={`field font-mono resize-y ${parsed.invalid.length ? '!border-[#f43f5e]/70' : ''}`}
    />
    {parsed.invalid.length > 0 ? (
      <span className="text-[11px] text-[#f43f5e] font-mono">
        Not a valid IP or CIDR block: {parsed.invalid.join(', ')}
      </span>
    ) : (
      <span className="text-[11px] text-[#77716c]">
        Only servers calling Limitzz from these IPs can use this key; anything else gets{' '}
        <code className="text-[#ff5a36]">403</code>. Use your backend’s public or NAT egress IP. Leave empty to allow any IP.
        IPv4, IPv6 and CIDR, separated by commas.
      </span>
    )}
  </div>
);
