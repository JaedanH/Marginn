/** Client switch between the classic analyse-item scanner and analyse-item-fast. */

export type ScannerMode = 'classic' | 'fast' | 'compare';

const COMPARE_KEY = 'marginn_scanner_compare';

function readViteScanner(): string {
  try {
    return String(import.meta.env.VITE_SCANNER ?? '').trim().toLowerCase();
  } catch {
    return '';
  }
}

/** Hidden compare: `?compare=1` or localStorage marginn_scanner_compare=1. */
export function scannerMode(search = typeof window !== 'undefined' ? window.location.search : ''): ScannerMode {
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  if (params.get('compare') === '1') return 'compare';
  try {
    if (typeof localStorage !== 'undefined' && localStorage.getItem(COMPARE_KEY) === '1') return 'compare';
  } catch {
    /* private mode */
  }
  return readViteScanner() === 'fast' ? 'fast' : 'classic';
}

export function scannerFunctionSlug(mode: ScannerMode = scannerMode()): 'analyse-item' | 'analyse-item-fast' {
  return mode === 'fast' ? 'analyse-item-fast' : 'analyse-item';
}

/** Fast path uploads a smaller JPEG so identification stays inside the latency budget. */
export function scanEncodeLongEdge(mode: ScannerMode = scannerMode()): number {
  return mode === 'classic' ? 1568 : 768;
}
