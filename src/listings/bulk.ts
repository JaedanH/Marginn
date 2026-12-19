export interface BulkAnalysis {
  title: string;
  brand: string;
  description: string;
  priceGbp: number;
  category?: string;
  photoUrls?: string[];
}

export interface BulkItemState<T> {
  id: string;
  item: T;
  status: 'queued' | 'running' | 'done' | 'error';
  error: string | null;
  analysis: BulkAnalysis | null;
}

export async function runBulkQueue<T extends { id: string }>(
  items: readonly T[],
  options: {
    concurrency: number;
    analyse: (item: T) => Promise<BulkAnalysis>;
  },
): Promise<BulkItemState<T>[]> {
  const concurrency = Math.max(1, Math.min(4, Math.floor(options.concurrency) || 1));
  const states: BulkItemState<T>[] = items.map((item) => ({
    id: item.id,
    item,
    status: 'queued',
    error: null,
    analysis: null,
  }));
  let cursor = 0;
  const worker = async () => {
    while (cursor < states.length) {
      const index = cursor;
      cursor += 1;
      const state = states[index];
      if (!state) return;
      state.status = 'running';
      try {
        state.analysis = await options.analyse(state.item);
        state.status = 'done';
      } catch (err) {
        state.status = 'error';
        state.error = err instanceof Error ? err.message : 'This photo could not be read.';
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, states.length) }, () => worker()));
  return states;
}

export function groupPhotos<T>(photos: T[], groups: number[][]): T[][] {
  return groups.map((indexes) => indexes.map((index) => photos[index]).filter((photo): photo is T => photo != null));
}
