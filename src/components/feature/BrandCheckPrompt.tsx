interface BrandCheckPromptProps {
  brand: string;
  confidence: number | null;
  onConfirm?: () => void;
  confirmLabel?: string;
  detail?: string;
}

/** Staff must check a weak brand read before that brand is allowed into the price. */
export default function BrandCheckPrompt({
  brand,
  confidence,
  onConfirm,
  confirmLabel = 'Use this brand',
  detail,
}: BrandCheckPromptProps) {
  const percent = confidence != null && confidence > 0 ? `${Math.round(confidence * 100)}%` : null;
  return (
    <div role="alert" className="mt-3 rounded-3xl border-2 border-brand-600 bg-brand-50 p-4 text-brand-700">
      <p className="text-sm font-bold">Check this brand before trusting the price</p>
      <p className="mt-1 text-sm">
        The read says {brand}
        {percent ? ` (${percent} confidence)` : ''}.
        {' '}
        {detail ?? 'It is left out of the price search until you confirm it or type the right name.'}
      </p>
      {onConfirm && (
        <button type="button" className="btn-primary mt-3" onClick={onConfirm}>
          {confirmLabel}
        </button>
      )}
    </div>
  );
}
