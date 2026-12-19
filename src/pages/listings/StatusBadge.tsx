import { useEffect, useState } from 'react';
import { resolvePhotoUrl } from '../../listings/photoStore';
import { STATUS_LABEL, type WorkflowStatus } from '../../listings/workflow';

const TONE: Record<WorkflowStatus, string> = {
  qc: 'bg-[#1a3d2b] text-white',
  active: 'bg-[#e8f2ec] text-[#1a3d2b]',
  sold: 'bg-[#122b1e] text-white',
  withdrawn: 'bg-stone-200 text-stone-600',
};

export default function StatusBadge({ status }: { status: WorkflowStatus }) {
  return (
    <span className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-semibold ${TONE[status]}`}>
      {STATUS_LABEL[status]}
    </span>
  );
}

export function Thumb({ src, alt, className = '' }: { src: string | null; alt: string; className?: string }) {
  const [resolved, setResolved] = useState<string | null>(src && !src.startsWith('listing-photos:') ? src : null);

  useEffect(() => {
    let cancel = false;
    if (!src) {
      setResolved(null);
      return;
    }
    void resolvePhotoUrl(src).then((url) => {
      if (!cancel) setResolved(url);
    });
    return () => {
      cancel = true;
    };
  }, [src]);

  if (!resolved) {
    return (
      <div className={`flex items-center justify-center bg-[#e8f2ec] text-sm font-semibold text-[#1a3d2b] ${className}`}>
        {alt.slice(0, 1).toUpperCase() || '·'}
      </div>
    );
  }
  return <img src={resolved} alt={alt} className={`object-cover ${className}`} />;
}
