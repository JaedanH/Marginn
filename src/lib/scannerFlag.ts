/** Client switch between the classic analyse-item scanner and Test Scanner 1. */

export type ScannerMode = 'classic' | 'test1' | 'compare';

export const TEST_SCANNER_LABEL = 'Test Scanner 1';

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
  return readViteScanner() === 'test1' ? 'test1' : 'classic';
}

export function scannerFunctionSlug(mode: ScannerMode = scannerMode()): 'analyse-item' | 'test-scanner-1' {
  return mode === 'test1' || mode === 'compare' ? 'test-scanner-1' : 'analyse-item';
}

/** Test Scanner 1 uploads a smaller JPEG so identification stays inside the latency budget. */
export function scanEncodeLongEdge(mode: ScannerMode = scannerMode()): number {
  return mode === 'classic' ? 1568 : 512;
}
