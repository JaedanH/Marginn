const KEY = 'marginn.donorMessages.v1';

export interface DonorPreview {
  id: string;
  text: string;
  status: 'not_sent';
  createdAt: string;
}

export function queueDonorPreview(input: { item: string; price: number; giftAid: boolean }): DonorPreview {
  const claim = input.giftAid ? ` Gift Aid at 25p per £1 would be £${(input.price * 0.25).toFixed(2)} if the donation is eligible.` : '';
  const row: DonorPreview = {
    id: crypto.randomUUID(),
    text: `Your ${input.item} sold for £${input.price}.${claim} This is not an HMRC retail Gift Aid message.`,
    status: 'not_sent',
    createdAt: new Date().toISOString(),
  };
  const current = readQueue();
  current.unshift(row);
  sessionStorage.setItem(KEY, JSON.stringify(current.slice(0, 20)));
  return row;
}

export function readQueue(): DonorPreview[] {
  try {
    const raw = sessionStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as DonorPreview[]) : [];
  } catch {
    return [];
  }
}
