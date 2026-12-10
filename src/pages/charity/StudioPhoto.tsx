import { Sparkles } from 'lucide-react';
import type { StudioBackdrop } from '../../charity/studioPhoto';

export default function StudioPhoto(props: {
  originalUrl: string;
  cleanedUrl: string | null;
  view: 'original' | 'clean';
  busy: boolean;
  note: string | null;
  error: string | null;
  backdrop: StudioBackdrop;
  onClean: (backdrop: StudioBackdrop) => void;
  onView: (view: 'original' | 'clean') => void;
}) {
  const showingClean = props.view === 'clean' && Boolean(props.cleanedUrl);
  const src = showingClean && props.cleanedUrl ? props.cleanedUrl : props.originalUrl;

  return (
    <div className="rounded-card border border-brand-100 bg-paper p-3">
      <img
        src={src}
        alt={showingClean ? 'Item on a studio backdrop' : 'Original item photo'}
        className="mx-auto max-h-56 w-full rounded-card bg-white object-contain"
      />
      <div className="mt-3 grid grid-cols-2 gap-2">
        <button
          type="button"
          className="btn-primary w-full px-3 text-sm"
          disabled={props.busy}
          onClick={() => props.onClean(props.backdrop)}
        >
          <Sparkles className="mr-2 h-4 w-4 shrink-0" aria-hidden="true" />
          {props.busy ? 'Cleaning…' : 'Clean background'}
        </button>
        <button
          type="button"
          className="btn-secondary w-full px-3 text-sm"
          onClick={() => props.onView('original')}
        >
          Use original photo
        </button>
      </div>
      <div className="mt-2 grid grid-cols-2 gap-2" role="group" aria-label="Studio backdrop">
        <button
          type="button"
          className={`${props.backdrop === '#f6f4f0' ? 'btn-primary' : 'btn-secondary'} w-full px-3 text-sm`}
          aria-pressed={props.backdrop === '#f6f4f0'}
          onClick={() => props.onClean('#f6f4f0')}
        >
          Paper studio
        </button>
        <button
          type="button"
          className={`${props.backdrop === '#ffffff' ? 'btn-primary' : 'btn-secondary'} w-full px-3 text-sm`}
          aria-pressed={props.backdrop === '#ffffff'}
          onClick={() => props.onClean('#ffffff')}
        >
          White studio
        </button>
      </div>
      <div className="mt-2 grid grid-cols-2 gap-2" role="group" aria-label="Before and after">
        <button
          type="button"
          className={`${props.view === 'original' || !props.cleanedUrl ? 'btn-primary' : 'btn-secondary'} w-full px-3 text-sm`}
          aria-pressed={props.view === 'original' || !props.cleanedUrl}
          onClick={() => props.onView('original')}
        >
          Before
        </button>
        <button
          type="button"
          className={`${showingClean ? 'btn-primary' : 'btn-secondary'} w-full px-3 text-sm`}
          aria-pressed={showingClean}
          disabled={!props.cleanedUrl}
          onClick={() => props.onView('clean')}
        >
          After
        </button>
      </div>
      {props.note && showingClean && <p className="mt-2 text-xs text-brand-700">{props.note}</p>}
      {props.error && <p className="mt-2 text-xs text-amber-800">{props.error}</p>}
      <p className="mt-2 text-[11px] leading-relaxed text-stone-500">
        MODNet weights and Transformers.js are Apache-2.0. If the model cannot load, an on-device cut is used. The original photo stays available.
      </p>
    </div>
  );
}
