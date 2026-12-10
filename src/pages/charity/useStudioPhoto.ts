import { useEffect, useRef, useState } from 'react';
import { canvasStudioCut, modnetStudioCut, type StudioBackdrop } from '../../charity/studioPhoto';

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T | null> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      () => {
        clearTimeout(timer);
        resolve(null);
      },
    );
  });
}

export function useStudioPhoto(originalUrl: string | null) {
  const [cleanedUrl, setCleanedUrl] = useState<string | null>(null);
  const [view, setView] = useState<'original' | 'clean'>('original');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [backdrop, setBackdrop] = useState<StudioBackdrop>('#f6f4f0');
  const requestId = useRef(0);

  useEffect(() => {
    requestId.current += 1;
    setCleanedUrl(null);
    setView('original');
    setNote(null);
    setError(null);
    setBusy(false);
  }, [originalUrl]);

  const clean = async (next?: StudioBackdrop) => {
    if (!originalUrl) return;
    const chosen = next ?? backdrop;
    const request = ++requestId.current;
    setBackdrop(chosen);
    setBusy(true);
    setError(null);
    try {
      const quick = await canvasStudioCut(originalUrl, chosen);
      if (request !== requestId.current) return;
      setCleanedUrl(quick.dataUrl);
      setView('clean');
      setNote(quick.note);
      setBusy(false);
      const sharper = await withTimeout(modnetStudioCut(originalUrl, chosen), 12000);
      if (request !== requestId.current || !sharper) return;
      setCleanedUrl(sharper.dataUrl);
      setNote(sharper.note);
    } catch (err) {
      if (request !== requestId.current) return;
      setView('original');
      setError(err instanceof Error ? err.message : 'The original photo is unchanged.');
      setBusy(false);
    }
  };

  return {
    originalUrl,
    cleanedUrl,
    view,
    setView,
    busy,
    note,
    error,
    backdrop,
    clean,
  };
}
