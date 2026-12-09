import { Link, NavLink } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';

const linkClass = ({ isActive }: { isActive: boolean }) =>
  `text-sm font-medium px-3 py-2 rounded-md ${
    isActive ? 'bg-[#1a3d2b] text-white' : 'text-gray-700 hover:bg-gray-100'
  }`;

export default function CharityShell({
  notice,
  children,
}: {
  notice: string | null;
  children: React.ReactNode;
}) {
  const { user } = useAuth();

  return (
    <div className="min-h-screen bg-[#f6f4f0] text-gray-900">
      <header className="bg-white border-b border-gray-200 sticky top-0 z-40">
        <div className="max-w-6xl mx-auto px-4 py-3 flex flex-wrap items-center gap-3 justify-between">
          <Link to="/" className="text-xl font-bold tracking-tight" style={{ color: '#1a3d2b' }}>
            Marginn
          </Link>
          <nav className="flex flex-wrap items-center gap-1">
            <NavLink to="/shop" end className={linkClass}>
              Floor
            </NavLink>
            <NavLink to="/shop/history" className={linkClass}>
              Priced items
            </NavLink>
            <NavLink to="/shop/shops" className={linkClass}>
              Shops
            </NavLink>
            <NavLink to="/shop/team" className={linkClass}>
              Team
            </NavLink>
            <NavLink to="/shop/reservations" className={linkClass}>
              Holds
            </NavLink>
            <NavLink to="/shop/insights" className={linkClass}>
              Insights
            </NavLink>
            <NavLink to="/shop/fulfilment" className={linkClass}>
              Pick and post
            </NavLink>
            <NavLink to="/shop/ebay" className={linkClass}>
              eBay sandbox
            </NavLink>
            <NavLink to="/pricing" className={linkClass}>
              Plans
            </NavLink>
          </nav>
          <div className="text-sm">
            {user ? (
              <span className="text-gray-500">{user.email}</span>
            ) : (
              <Link to="/signin" className="font-medium text-[#1a3d2b]">
                Sign in
              </Link>
            )}
          </div>
        </div>
      </header>
      {notice && (
        <div className="bg-amber-50 border-b border-amber-200">
          <p className="max-w-6xl mx-auto px-4 py-3 text-sm text-amber-950">{notice}</p>
        </div>
      )}
      <main className="max-w-6xl mx-auto px-4 py-6">{children}</main>
    </div>
  );
}
