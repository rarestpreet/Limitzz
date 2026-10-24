import React, { useState } from 'react';
import { KeyComponent, KeyStrategyConfig, KeyStrategyType } from '../../types/policy';
import { KEY_STRATEGY_DETAILS, COMPOSITE_FIELD_OPTIONS } from '../../utils/keyStrategy';
import { Check } from 'lucide-react';

interface KeyStrategySelectorProps {
  value: KeyStrategyConfig;
  onChange: (config: KeyStrategyConfig) => void;
}

export const KeyStrategySelector: React.FC<KeyStrategySelectorProps> = ({ value, onChange }) => {
  const currentType = (value?.type === 'USER' ? 'USER_ID' : value?.type === 'COMPOSITE' ? 'CUSTOM' : value?.type) || 'IP';
  
  // Custom composite fields
  const currentFields: KeyComponent[] = (value?.fields as KeyComponent[]) || (value?.custom as KeyComponent[]) || ['USER_ID', 'IP'];

  const [hoveredStrategy, setHoveredStrategy] = useState<'IP' | 'USER_ID' | 'ENDPOINT' | 'CUSTOM' | null>(null);

  const handleSelectType = (selectedType: 'IP' | 'USER_ID' | 'ENDPOINT' | 'CUSTOM') => {
    if (selectedType === 'CUSTOM') {
      onChange({
        type: 'CUSTOM',
        fields: currentFields.length > 0 ? currentFields : ['USER_ID', 'IP'],
      });
    } else {
      onChange({
        type: selectedType,
      });
    }
  };

  const handleToggleField = (fieldKey: KeyComponent) => {
    const exists = currentFields.includes(fieldKey);
    let updated: KeyComponent[];
    if (exists) {
      updated = currentFields.filter(f => f !== fieldKey);
    } else {
      updated = [...currentFields, fieldKey];
    }
    // Prevent leaving with 0 fields
    if (updated.length === 0) {
      updated = [fieldKey];
    }
    onChange({
      type: 'CUSTOM',
      fields: updated,
    });
  };

  const activeMeta = KEY_STRATEGY_DETAILS[currentType as 'IP' | 'USER_ID' | 'ENDPOINT' | 'CUSTOM'] || KEY_STRATEGY_DETAILS.IP;
  const displayMeta = hoveredStrategy ? KEY_STRATEGY_DETAILS[hoveredStrategy] : activeMeta;

  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex items-center justify-between">
        <label className="field-label">Count requests per</label>
        <span className="text-[10px] font-mono text-[#77716c]">
          Uses the fields you send with each check
        </span>
      </div>

      {/* Strategy Selector Buttons */}
      <div className="grid grid-cols-2 sm:grid-cols-4 border-t border-l border-white/[0.12]">
        {(['IP', 'USER_ID', 'ENDPOINT', 'CUSTOM'] as const).map(strategy => {
          const meta = KEY_STRATEGY_DETAILS[strategy];
          const isSelected = currentType === strategy;
          return (
            <div
              key={strategy}
              className="relative group"
              onMouseEnter={() => setHoveredStrategy(strategy)}
              onMouseLeave={() => setHoveredStrategy(null)}
            >
              <button
                type="button"
                onClick={() => handleSelectType(strategy)}
                className={`w-full h-full py-2.5 px-2 text-xs font-mono transition-colors flex flex-col items-center justify-center gap-0.5 border-r border-b border-white/[0.12] ${
                  isSelected
                    ? 'bg-[#ef233c]/[0.08] text-[#f2efe9] font-bold shadow-[inset_0_-2px_0_0_#ef233c]'
                    : 'text-[#8f8a85] hover:text-[#f2efe9] hover:bg-white/[0.03]'
                }`}
              >
                <span className="text-xs">{strategy === 'CUSTOM' ? 'CUSTOM' : strategy}</span>
                <span className="text-[9px] font-sans opacity-70 truncate max-w-full">
                  {meta.label}
                </span>
              </button>

              {/* Hover Tooltip Overview */}
              <div className="absolute bottom-full left-1/2 -translate-x-1/2 mb-2 w-56 p-2.5 bg-[#0a0808] border border-white/[0.18] shadow-[6px_6px_0_0_rgba(0,0,0,0.85)] text-left pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity z-50">
                <div className="flex items-center justify-between gap-1 mb-1">
                  <span className="font-bold text-[11px] text-[#f2efe9]">{meta.label}</span>
                  <span className="stamp text-[#ff5a36] !text-[9px]">
                    {meta.badge}
                  </span>
                </div>
                <p className="text-[10px] text-[#c9c4bd] leading-tight mb-1.5">
                  {meta.hoverOverview}
                </p>
                <div className="text-[9px] font-mono text-[#8f8a85] border-t border-white/[0.08] pt-1.5">
                  e.g. <code className="text-[#ff5a36]">{meta.example}</code>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Live Strategy Overview Card */}
      <div className="p-3 panel flex flex-col gap-2">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2">
            <div>
              <span className="text-xs font-semibold text-[#f2efe9]">{displayMeta.label}</span>
              <span className="ml-2 stamp text-[#77716c]">
                {displayMeta.badge}
              </span>
            </div>
          </div>
          <span className="text-[10px] font-mono text-[#8f8a85]">
            e.g. <code className="text-[#ff5a36]">{displayMeta.example}</code>
          </span>
        </div>
        <p className="text-[11px] text-[#8f8a85] leading-relaxed">
          {displayMeta.hoverOverview}
        </p>
      </div>

      {/* Composite / Custom Multi-Select Options */}
      {currentType === 'CUSTOM' && (
        <div className="p-3.5 bg-[#080606] border border-white/[0.12] shadow-[inset_3px_0_0_0_#ff5a36] flex flex-col gap-3 animate-in fade-in duration-150">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5">
              <span className="field-label text-[#f2efe9]">Combine fields</span>
            </div>
            <span className="text-[10px] text-[#ff5a36] font-mono">
              Each unique combination gets its own limit
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            {COMPOSITE_FIELD_OPTIONS.map(field => {
              const isChecked = currentFields.includes(field.key);
              return (
                <button
                  key={field.key}
                  type="button"
                  onClick={() => handleToggleField(field.key)}
                  className={`p-2.5 border text-left flex flex-col gap-1 transition-all ${
                    isChecked
                      ? 'bg-[#ff5a36]/[0.06] border-[#ff5a36]/60 text-[#f2efe9]'
                      : 'bg-transparent border-white/[0.1] text-[#77716c] hover:border-white/[0.25]'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold font-mono text-[#ff5a36]">
                      {field.key}
                    </span>
                    <div
                      className={`w-4 h-4 flex items-center justify-center border ${
                        isChecked
                          ? 'bg-[#ff5a36] border-[#ff5a36] text-black'
                          : 'border-white/[0.2] bg-transparent'
                      }`}
                    >
                      {isChecked && <Check className="w-3 h-3 stroke-[3]" />}
                    </div>
                  </div>
                  <span className="text-[10px] font-mono text-[#8f8a85]">
                    "{field.attribute}" in the request
                  </span>
                  <span className="text-[9px] text-[#77716c] line-clamp-2">
                    {field.description}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Composite Key Formula Preview */}
          <div className="pt-2 border-t border-white/[0.08] flex items-center justify-between">
            <span className="text-[10px] text-[#8f8a85] font-mono">Counted per:</span>
            <code className="text-xs font-mono text-[#ff5a36]">
              {currentFields.map(f => {
                if (f === 'USER_ID') return 'userId';
                if (f === 'IP') return 'clientIp';
                if (f === 'ENDPOINT') return 'endpoint';
                return String(f).toLowerCase();
              }).join(' + ')}
            </code>
          </div>
        </div>
      )}
    </div>
  );
};
