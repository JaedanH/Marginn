import { Link, NavLink } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';

const links = [
  { to: '/shop', label: 'Floor', end: true },
  { to: '/shop/qc', label: 'QC' },
  { to: '/shop/strategies', label: 'Strategies' },
  { to: '/shop/channels', label: 'Channels' },
  { to: '/shop/bulk', label: 'Bulk' },
  { to: '/shop/labels', label: 'Labels' },
  { to: '/shop/hq', label: 'HQ' },
  { to: '/shop/history', label: 'Priced' },
  { to: '/shop/shops', label: 'Shops' },
  { to: '/shop/team', label: 'Team' },
  { to: '/shop/reservations', label: 'Holds' },
  { to: '/shop/insights', label: 'Insights' },
  { to: '/shop/fulfilment', label: 'Pick and post' },
  { to: '/shop/ebay', label: 'eBay sandbox' },
  { to: '/pricing', label: 'Plans' },
];

export default function CharityShell({
  notice,
  children,
}: {
  notice: string | null;
  children: React.ReactNode;
}) {
  const { user } = useAuth();

  return (
    <div className="min-h-screen bg-paper text-stone-900">
      <header className="sticky top-0 z-40 border-b border-brand-100 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3">
          <Link to="/" className="text-xl font-bold tracking-tight text-brand-600">Marginn</Link>
          <div className="text-sm">
            {user ? (
              <span className="text-stone-500">{user.email}</span>
            ) : (
              <Link to="/signin" className="font-semibold text-brand-700">Sign in</Link>
            )}
          </div>
        </div>
        <nav className="mx-auto flex max-w-6xl gap-2 overflow-x-auto px-4 pb-3" aria-label="Shop">
          {links.map((link) => (
            <NavLink
              key={link.to}
              to={link.to}
              end={link.end}
              className={({ isActive }) =>
                `shrink-0 rounded-full px-4 py-2.5 text-sm font-semibold ${
                  isActive ? 'bg-brand-600 text-white' : 'bg-brand-50 text-brand-700'
                }`
              }
            >
              {link.label}
            </NavLink>
          ))}
        </nav>
      </header>
      {notice && (
        <div className="border-b border-brand-200 bg-brand-50">
          <p className="mx-auto max-w-6xl px-4 py-3 text-sm text-brand-700">{notice}</p>
        </div>
      )}
      <main className="mx-auto max-w-6xl px-4 py-6">{children}</main>
    </div>
  );
}
