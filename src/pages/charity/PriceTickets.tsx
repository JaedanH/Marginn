import { CATEGORY_LABELS, CONDITION_LABELS, formatGbp, type ShopCategory, type ShopCondition } from '../../charity/pricingGuide';

export interface PriceTicket {
  id: string;
  category: ShopCategory;
  brand: string;
  style: string;
  condition: ShopCondition;
  price: number | null;
  sendOnline: boolean;
  giftAid: boolean;
  donorReference: string;
}

export default function PriceTickets({
  tickets,
  shopName,
}: {
  tickets: PriceTicket[];
  shopName: string;
}) {
  if (tickets.length === 0) return null;

  return (
    <div id="price-tickets" className="hidden print:block">
      <div className="flex flex-wrap">
        {tickets.map((ticket) => (
          <article key={ticket.id} className="price-ticket">
            <p className="text-[10px] uppercase tracking-widest">{shopName}</p>
            <p className="text-sm font-semibold leading-tight mt-1">
              {CATEGORY_LABELS[ticket.category]}
              {ticket.brand ? ` · ${ticket.brand}` : ''}
            </p>
            <p className="text-[11px] text-black">
              {CONDITION_LABELS[ticket.condition]}
              {ticket.style ? ` · ${ticket.style}` : ''}
            </p>
            <p className="text-3xl font-bold leading-none mt-2">
              {ticket.price == null ? '—' : formatGbp(ticket.price)}
            </p>
            <p className="text-[10px] mt-1">Rail price · about 2 weeks</p>
            <p className="text-[9px] mt-1">Till id {ticket.id}</p>
            {ticket.sendOnline && <p className="text-xs font-bold mt-1">SEND ONLINE</p>}
            {ticket.giftAid && (
              <p className="text-[10px] mt-1">
                Gift Aid{ticket.donorReference ? ` · ${ticket.donorReference}` : ''}
              </p>
            )}
          </article>
        ))}
      </div>
    </div>
  );
}
