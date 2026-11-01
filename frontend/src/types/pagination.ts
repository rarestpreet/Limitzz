/**
 * Envelope returned by every list endpoint (projects, policies, API keys).
 * The backend serialises the boolean flags as `first` / `last`; `isFirst` / `isLast` are accepted too.
 */
export interface PageResponse<T> {
  content: T[];
  pageNumber: number;
  pageSize: number;
  totalElements: number;
  totalPages: number;
  first?: boolean;
  last?: boolean;
  isFirst?: boolean;
  isLast?: boolean;
  hasNext: boolean;
  hasPrevious: boolean;
}

export interface PageParams {
  page?: number;
  size?: number;
  /** `field,asc` or `field,desc` */
  sort?: string;
}

/** Largest page size the backend allows. */
export const MAX_PAGE_SIZE = 100;

/** Builds a query string from defined, non-empty values only. */
export function toQuery(params: object): string {
  const q = new URLSearchParams();
  Object.entries(params as Record<string, unknown>).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '') q.set(key, String(value));
  });
  const s = q.toString();
  return s ? `?${s}` : '';
}
