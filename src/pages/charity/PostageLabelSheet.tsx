import { useEffect, useRef } from 'react';
import { Printer, X } from 'lucide-react';
import type { PostageLabelRecord } from '../../charity/postage';

/** Code 39 patterns (ISO/IEC 16388). 1 = wide, 0 = narrow. Bars and spaces alternate, starting with a bar. */
const CODE39: Record<string, string> = {
  '0': '000110100',
  '1': '100100001',
  '2': '001100001',
  '3': '101100000',
  '4': '000110001',
  '5': '100110000',
  '6': '001110000',
  '7': '000100101',
  '8': '100100100',
  '9': '001100100',
  A: '100001001',
  B: '001001001',
  C: '101001000',
  D: '000011001',
  E: '100011000',
  F: '001011000',
  G: '000001101',
  H: '100001100',
  I: '001001100',
  J: '000011100',
  K: '100000011',
  L: '001000011',
  M: '101000010',
  N: '000010011',
  O: '100010010',
  P: '001010010',
  Q: '000000111',
  R: '100000110',
  S: '001000110',
  T: '000010110',
  U: '110000001',
  V: '011000001',
  W: '111000000',
  X: '110100001',
  Y: '011100000',
  Z: '110010000',
  '-': '010000101',
  '.': '110000100',
  ' ': '011000100',
  '*': '010010100',
};

function drawCode39(canvas: HTMLCanvasElement, value: string) {
  const text = `*${value.toUpperCase().replace(/[^0-9A-Z \-.]/g, '')}*`;
  const narrow = 2;
  const wide = 5;
  let units = 0;
  for (const char of text) {
    const pattern = CODE39[char];
    if (!pattern) continue;
    for (const bit of pattern) units += bit === '1' ? wide : narrow;
    units += narrow;
  }
  canvas.width = units + 20;
  canvas.height = 78;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#111111';
  let x = 10;
  for (const char of text) {
    const pattern = CODE39[char];
    if (!pattern) continue;
    for (let i = 0; i < pattern.length; i++) {
      const width = pattern[i] === '1' ? wide : narrow;
      if (i % 2 === 0) ctx.fillRect(x, 6, width, 66);
      x += width;
    }
    x += narrow;
  }
}

export default function PostageLabelSheet(props: {
  label: PostageLabelRecord;
  onClose: () => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const { label } = props;

  useEffect(() => {
    if (canvasRef.current) drawCode39(canvasRef.current, label.trackingNumber);
  }, [label.trackingNumber]);

  return (
    <div className="fixed inset-0 z-50 overflow-auto bg-stone-900/50 p-3" role="dialog" aria-modal="true" aria-labelledby="postage-label-title">
      <div className="mx-auto mb-3 flex max-w-[4in] justify-end gap-2 print:hidden">
        <button type="button" className="btn-secondary px-3" onClick={() => window.print()}>
          <Printer className="mr-2 h-4 w-4" aria-hidden="true" />
          Print 4×6
        </button>
        <button type="button" className="btn-primary px-3" onClick={props.onClose}>
          <X className="mr-2 h-4 w-4" aria-hidden="true" />
          Close
        </button>
      </div>
      <article
        id="postage-label"
        className="mx-auto flex w-full max-w-[4in] flex-col border-4 border-stone-900 bg-white p-3 text-stone-900 shadow-card"
        style={{ minHeight: '6in' }}
      >
        <p className="bg-brand-600 px-2 py-1 text-center text-[11px] font-bold uppercase tracking-[0.14em] text-white">
          {label.test ? 'Test / Sandbox · not valid for carriage' : 'Live postage label'}
        </p>
        <p id="postage-label-title" className="mt-3 text-lg font-bold leading-tight">{label.serviceLabel}</p>
        <p className="mt-1 inline-flex w-fit rounded-xl bg-brand-50 px-2 py-1 text-xs font-semibold uppercase tracking-wide text-brand-700">
          {label.presetLabel}
        </p>
        <div className="mt-4 grid grid-cols-1 gap-3 text-sm">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-stone-500">From</p>
            <p className="font-semibold">{label.from.name}</p>
            <p>{label.from.line1}</p>
            <p>{label.from.city}</p>
            <p>{label.from.postcode}</p>
            <p>United Kingdom</p>
          </div>
          <div className="border-t border-stone-200 pt-3">
            <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-stone-500">To</p>
            <p className="text-base font-bold">{label.to.name}</p>
            <p>{label.to.line1}</p>
            <p>{label.to.city}</p>
            <p className="text-base font-bold">{label.to.postcode}</p>
            <p>United Kingdom</p>
          </div>
        </div>
        <div className="mt-4">
          <canvas ref={canvasRef} className="h-16 w-full" aria-hidden="true" />
          <p className="text-center font-mono text-sm font-bold tracking-wide">{label.trackingNumber}</p>
          <p className="text-center text-[10px] uppercase tracking-wide text-stone-500">Test barcode · not a carrier scan</p>
        </div>
        <p className="mt-auto pt-4 text-[11px] leading-relaxed text-stone-600">{label.note}</p>
        {label.labelUrl && (
          <a className="mt-2 text-xs font-semibold text-brand-700 underline print:hidden" href={label.labelUrl} target="_blank" rel="noreferrer">
            Open carrier PDF
          </a>
        )}
      </article>
    </div>
  );
}
