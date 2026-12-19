import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Images } from 'lucide-react';
import CharityShell from '../charity/CharityShell';
import { identifyPhotos } from '../../charity/scan/pipeline';
import type { ScanPhoto } from '../../charity/scan/types';
import { CATEGORY_LABELS } from '../../charity/pricingGuide';
import { runBulkQueue, type BulkAnalysis } from '../../listings/bulk';
import { scannedDraftTitle } from '../../listings/draftTitle';
import { storeListingPhoto } from '../../listings/photoStore';
import { listingShellNotice } from '../../listings/parityStore';
import { useListingWorkflow } from '../../listings/useListingWorkflow';
import { useStaffRole } from '../../listings/useStaffRole';
import { useAuth } from '../../context/AuthContext';

interface BatchItem {
  id: string;
  files: File[];
  previews: string[];
}

export default function BulkUploadPage() {
  const workflow = useListingWorkflow();
  const staff = useStaffRole();
  const { user } = useAuth();
  const [items, setItems] = useState<BatchItem[]>([]);
  const [progress, setProgress] = useState<Record<string, { status: string; error?: string; draftId?: string }>>({});
  const [busy, setBusy] = useState(false);
  const banner = listingShellNotice(workflow);

  const addFiles = (list: FileList | File[]) => {
    const next = Array.from(list).filter((file) => file.type.startsWith('image/')).map((file) => ({
      id: crypto.randomUUID(),
      files: [file],
      previews: [URL.createObjectURL(file)],
    }));
    setItems((current) => [...current, ...next]);
  };

  const groupWithPrevious = (id: string) => {
    setItems((current) => {
      const index = current.findIndex((row) => row.id === id);
      if (index <= 0) return current;
      const previous = current[index - 1];
      const row = current[index];
      if (!previous || !row) return current;
      const merged = { ...previous, files: [...previous.files, ...row.files], previews: [...previous.previews, ...row.previews] };
      return current.filter((item) => item.id !== id).map((item) => (item.id === previous.id ? merged : item));
    });
  };

  const analyseItem = async (item: BatchItem): Promise<BulkAnalysis> => {
    const photos: ScanPhoto[] = item.files.map((file, index) => ({
      role: index === 0 ? 'front' : 'extra',
      file,
    }));
    const draft = await Promise.race([
      identifyPhotos(photos, { clip: false }),
      new Promise<never>((_, reject) => {
        setTimeout(() => reject(new Error('The scan did not finish. Queue this item with its filename and set the price in QC.')), 12000);
      }),
    ]);
    const brand = draft.brand.value.trim();
    const category = draft.category.value ?? '';
    const title = scannedDraftTitle({
      brand,
      category,
      productLine: draft.productLine,
    });
    return {
      title,
      brand,
      description: draft.note,
      priceGbp: 1,
      category: category ? CATEGORY_LABELS[category] : '',
    };
  };

  const queueItem = async (analysis: BulkAnalysis, files: File[] = []) => {
    const photoUrls = analysis.photoUrls ?? await Promise.all(files.map((file) => storeListingPhoto(file, user?.id ?? null)));
    const created = await workflow.createDraft({
      title: analysis.title,
      priceGbp: analysis.priceGbp,
      brand: analysis.brand,
      photoUrls,
      category: analysis.category,
    });
    if (!created.ok) throw new Error(created.error);
    return created.id;
  };

  const run = async () => {
    if (!staff.allowed('bulk_upload')) return;
    setBusy(true);
    setProgress(Object.fromEntries(items.map((item) => [item.id, { status: 'queued' }])));
    try {
      const states = await runBulkQueue(items, { concurrency: 2, analyse: analyseItem });
      for (const state of states) {
        if (state.status === 'error' || !state.analysis) {
          setProgress((current) => ({ ...current, [state.id]: { status: 'error', error: state.error ?? 'Could not read this photo.' } }));
          continue;
        }
        try {
          const source = items.find((item) => item.id === state.id);
          const draftId = await queueItem(state.analysis, source?.files ?? []);
          setProgress((current) => ({ ...current, [state.id]: { status: 'done', draftId } }));
        } catch (err) {
          setProgress((current) => ({
            ...current,
            [state.id]: { status: 'error', error: err instanceof Error ? err.message : 'Could not add the draft.' },
          }));
        }
      }
    } finally {
      setBusy(false);
    }
  };

  const queueAnyway = async (item: BatchItem) => {
    try {
      const draftId = await queueItem({
        title: scannedDraftTitle({ title: 'Shop item' }),
        brand: '',
        description: 'Queued without a scan read. Set the price in QC. The £1 figure is a placeholder, not a sold price.',
        priceGbp: 1,
      }, item.files);
      setProgress((current) => ({ ...current, [item.id]: { status: 'done', draftId } }));
    } catch (err) {
      setProgress((current) => ({
        ...current,
        [item.id]: { status: 'error', error: err instanceof Error ? err.message : 'Could not add the draft.' },
      }));
    }
  };

  return (
    <CharityShell notice={banner}>
      <div className="mx-auto max-w-lg space-y-4" data-testid="bulk-upload">
        <Link to="/shop/qc" className="text-sm font-semibold text-[#1a3d2b]">QC queue</Link>
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#2d5a40]">Intake</p>
          <h1 className="mt-1 text-3xl font-bold tracking-tight text-[#122b1e]">Bulk photos</h1>
          <p className="mt-2 text-sm text-stone-600">
            Drop one photo per item, or group photos into one item. Each item runs through the shop scan, then lands in QC at £1 until you set the rail price.
          </p>
        </div>
        <label className="block rounded-[24px] border border-dashed border-[#a3cbb3] bg-white p-6 text-center shadow-card">
          <Images className="mx-auto h-6 w-6 text-[#1a3d2b]" aria-hidden="true" />
          <span className="mt-2 block text-sm font-semibold text-[#122b1e]">Add photos</span>
          <input
            className="mt-3 block w-full text-sm"
            type="file"
            accept="image/*"
            multiple
            onChange={(event) => {
              if (event.target.files) addFiles(event.target.files);
              event.target.value = '';
            }}
          />
        </label>
        <ul className="space-y-3">
          {items.map((item, index) => {
            const state = progress[item.id];
            return (
              <li key={item.id} className="rounded-[24px] bg-white p-4 shadow-card">
                <div className="flex gap-2 overflow-hidden">
                  {item.previews.map((src) => (
                    <img key={src} src={src} alt="" className="h-16 w-16 rounded-2xl object-cover" />
                  ))}
                </div>
                <p className="mt-2 text-sm font-semibold text-[#122b1e]">{item.files.length} photo{item.files.length === 1 ? '' : 's'}</p>
                {state?.status === 'error' && <p className="mt-1 text-sm text-[#122b1e]" role="alert">{state.error}</p>}
                {state?.status === 'done' && <p className="mt-1 text-sm text-[#1a3d2b]">In the QC queue.</p>}
                <div className="mt-3 flex flex-wrap gap-2">
                  {index > 0 && (
                    <button type="button" className="btn-secondary" disabled={busy} onClick={() => groupWithPrevious(item.id)}>
                      Group with previous
                    </button>
                  )}
                  {state?.status === 'error' && (
                    <button type="button" className="btn-secondary" onClick={() => void queueAnyway(item)}>Queue with filename</button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
        <button type="button" className="btn-primary w-full" disabled={busy || items.length === 0 || !staff.allowed('bulk_upload')} onClick={() => void run()}>
          {busy ? 'Reading photos…' : `Run ${items.length} item${items.length === 1 ? '' : 's'} into QC`}
        </button>
        {!staff.allowed('bulk_upload') && <p className="text-sm text-stone-600">This practice role cannot add drafts.</p>}
      </div>
    </CharityShell>
  );
}
