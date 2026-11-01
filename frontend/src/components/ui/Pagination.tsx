import React from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

interface PaginationProps {
  /** 0-indexed */
  page: number;
  size: number;
  totalPages: number;
  totalElements: number;
  onPageChange: (page: number) => void;
  onSizeChange: (size: number) => void;
  sizes?: number[];
  disabled?: boolean;
}

/** Ruled footer for server-paginated tables: range, page buttons and rows-per-page. */
export const Pagination: React.FC<PaginationProps> = ({
  page,
  size,
  totalPages,
  totalElements,
  onPageChange,
  onSizeChange,
  sizes = [5, 10, 25],
  disabled = false,
}) => {
  const from = totalElements === 0 ? 0 : page * size + 1;
  const to = Math.min(totalElements, (page + 1) * size);
  const lastPage = Math.max(0, totalPages - 1);
  const navBtn =
    'flex items-center gap-1 px-2.5 py-1.5 border border-white/[0.12] text-[#c9c4bd] hover:text-[#f2efe9] hover:border-white/30 transition-colors disabled:opacity-30 disabled:pointer-events-none';

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 border-t border-white/[0.1] font-mono text-[11px] text-[#8f8a85]">
      <span className="tabular-nums">
        {from}–{to} of {totalElements}
      </span>

      <div className="flex items-center gap-4">
        <label className="flex items-center gap-2">
          <span className="text-[#77716c]">Rows</span>
          <div className="flex border-t border-l border-white/[0.12]">
            {sizes.map(s => (
              <button
                key={s}
                type="button"
                disabled={disabled}
                onClick={() => onSizeChange(s)}
                className={`px-2 py-1 border-r border-b border-white/[0.12] tabular-nums transition-colors ${
                  s === size ? 'bg-[#ef233c] text-[#060505] font-bold' : 'hover:text-[#f2efe9]'
                }`}
              >
                {s}
              </button>
            ))}
          </div>
        </label>

        <div className="flex items-center gap-2">
          <button type="button" className={navBtn} disabled={disabled || page <= 0} onClick={() => onPageChange(page - 1)}>
            <ChevronLeft className="w-3.5 h-3.5" /> Prev
          </button>
          <span className="tabular-nums text-[#c9c4bd]">
            {totalPages === 0 ? 0 : page + 1} / {totalPages}
          </span>
          <button
            type="button"
            className={navBtn}
            disabled={disabled || page >= lastPage}
            onClick={() => onPageChange(page + 1)}
          >
            Next <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
};
