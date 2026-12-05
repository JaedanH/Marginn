import { useState } from 'react';
import type { ScanPhoto, ScanPhotoRole } from '../../charity/scan/types';

const SLOTS: Array<{ role: ScanPhotoRole; title: string; hint: string }> = [
  { role: 'front', title: 'Front', hint: 'Whole item, flat if you can' },
  { role: 'brand_label', title: 'Brand label', hint: 'The woven or printed brand' },
  { role: 'care_label', title: 'Care and size', hint: 'Size and fibre percentages' },
];

export default function GuidedCapture({
  onPhotos,
  busy,
}: {
  onPhotos: (photos: ScanPhoto[], options: { clip: boolean }) => void;
  busy: boolean;
}) {
  const [files, setFiles] = useState<Partial<Record<ScanPhotoRole, File>>>({});
  const [previews, setPreviews] = useState<Partial<Record<ScanPhotoRole, string>>>({});
  const [extras, setExtras] = useState<File[]>([]);
  const [useClip, setUseClip] = useState(false);

  const take = (role: ScanPhotoRole, file: File | null) => {
    if (!file || !file.type.startsWith('image/')) return;
    setFiles((current) => ({ ...current, [role]: file }));
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setPreviews((current) => ({ ...current, [role]: reader.result as string }));
      }
    };
    reader.readAsDataURL(file);
  };

  const photos = (): ScanPhoto[] => {
    const main = SLOTS.flatMap((slot) => (files[slot.role] ? [{ role: slot.role, file: files[slot.role] as File }] : []));
    return [...main, ...extras.map((file) => ({ role: 'extra' as const, file }))];
  };

  return (
    <div>
      <p className="text-sm text-gray-600 mb-3">Three shots. Front, brand label, then the care and size label. You can skip a shot.</p>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {SLOTS.map((slot) => (
          <label key={slot.role} className="border border-dashed border-gray-300 rounded-xl p-3 bg-gray-50 text-center cursor-pointer">
            <span className="block text-sm font-semibold">{slot.title}</span>
            <span className="block text-xs text-gray-500 mb-2">{slot.hint}</span>
            {previews[slot.role] ? (
              <img src={previews[slot.role]} alt="" className="h-28 w-full object-contain rounded" />
            ) : (
              <span className="block text-xs text-gray-400 py-6">Camera</span>
            )}
            <input
              type="file"
              accept="image/*"
              capture="environment"
              className="sr-only"
              onChange={(event) => take(slot.role, event.target.files?.[0] ?? null)}
            />
          </label>
        ))}
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          disabled={busy || photos().length === 0}
          onClick={() => onPhotos(photos(), { clip: useClip })}
          className="bg-[#1a3d2b] text-white text-sm font-semibold px-4 py-2 rounded-md disabled:opacity-50"
        >
          {busy ? 'Reading labels…' : 'Read photos'}
        </button>
        {extras.length < 3 && (
          <label className="text-sm font-medium border border-gray-300 rounded-md px-3 py-2 cursor-pointer">
            Extra photo ({extras.length + 3}/6)
            <input
              type="file"
              accept="image/*"
              capture="environment"
              className="sr-only"
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) setExtras((current) => [...current, file].slice(0, 3));
              }}
            />
          </label>
        )}
        <label className="text-sm flex items-center gap-2">
          <input type="checkbox" checked={useClip} onChange={(event) => setUseClip(event.target.checked)} />
          Classify category with CLIP (downloads the model once, about 90MB)
        </label>
      </div>
    </div>
  );
}
