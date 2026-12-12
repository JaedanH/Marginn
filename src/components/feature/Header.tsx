import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Menu, X } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';

const links = [
  { href: '/#how', label: 'How it works' },
  { href: '/#pricing', label: 'Pricing' },
  { to: '/shop', label: 'Shop floor' },
  { to: '/browse', label: 'Browse' },
];

export default function Header() {
  const navigate = useNavigate();
  const { user, profile, signOut } = useAuth();
  const { showToast } = useToast();
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const userInitial = user?.email?.[0]?.toUpperCase() ?? '?';
  const charityPlan = profile?.plan === 'charity_shop';

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setDropdownOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleSignOut = async () => {
    setDropdownOpen(false);
    setMenuOpen(false);
    await signOut();
    showToast('Signed out', 'success');
    navigate('/');
  };

  return (
    <header className="sticky top-0 z-50 border-b border-brand-100 bg-white/95 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4">
        <Link to="/" className="text-2xl font-bold tracking-tight text-brand-600">Marginn</Link>
        <nav className="hidden items-center gap-6 text-sm font-medium text-stone-700 md:flex" aria-label="Primary">
          {links.map((link) => (
            link.to ? (
              <Link key={link.label} to={link.to} className="hover:text-brand-600">{link.label}</Link>
            ) : (
              <a key={link.label} href={link.href} className="hover:text-brand-600">{link.label}</a>
            )
          ))}
        </nav>
        <div className="flex items-center gap-2">
          {charityPlan && (
            <span className="hidden rounded-full bg-brand-50 px-3 py-1.5 text-xs font-semibold text-brand-700 sm:inline">
              £29 / shop
            </span>
          )}
          {user ? (
            <div className="relative" ref={dropdownRef}>
              <button
                type="button"
                onClick={() => setDropdownOpen(!dropdownOpen)}
                className="flex h-11 w-11 items-center justify-center rounded-full bg-brand-600 text-sm font-bold text-white"
                aria-expanded={dropdownOpen}
                aria-label="Account menu"
              >
                {userInitial}
              </button>
              {dropdownOpen && (
                <div className="absolute right-0 top-12 z-50 min-w-[220px] rounded-2xl border border-brand-100 bg-white py-2 shadow-card">
                  <p className="truncate px-4 py-2 text-xs text-stone-500">{user.email}</p>
                  <Link to="/shop" onClick={() => setDropdownOpen(false)} className="block px-4 py-3 text-sm hover:bg-brand-50">Shop floor</Link>
                  <Link to="/browse" onClick={() => setDropdownOpen(false)} className="block px-4 py-3 text-sm hover:bg-brand-50">Browse</Link>
                  <Link to="/shop/fulfilment" onClick={() => setDropdownOpen(false)} className="block px-4 py-3 text-sm hover:bg-brand-50">Pick and post</Link>
                  <Link to="/pricing" onClick={() => setDropdownOpen(false)} className="block px-4 py-3 text-sm hover:bg-brand-50">Plans</Link>
                  <button type="button" onClick={() => void handleSignOut()} className="w-full px-4 py-3 text-left text-sm text-red-700 hover:bg-red-50">
                    Sign out
                  </button>
                </div>
              )}
            </div>
          ) : (
            <>
              <Link to="/signin" className="hidden min-h-11 items-center px-3 text-sm font-semibold text-brand-700 sm:inline-flex">Sign in</Link>
              <Link to="/signup" className="btn-primary min-h-11 px-4">Free for shops</Link>
            </>
          )}
          <button
            type="button"
            className="inline-flex h-11 w-11 items-center justify-center rounded-xl text-brand-700 md:hidden"
            aria-expanded={menuOpen}
            aria-label={menuOpen ? 'Close menu' : 'Open menu'}
            onClick={() => setMenuOpen((open) => !open)}
          >
            {menuOpen ? <X className="h-6 w-6" /> : <Menu className="h-6 w-6" />}
          </button>
        </div>
      </div>
      {menuOpen && (
        <nav className="border-t border-brand-100 bg-white px-4 py-3 md:hidden" aria-label="Mobile">
          {links.map((link) => (
            link.to ? (
              <Link key={link.label} to={link.to} onClick={() => setMenuOpen(false)} className="block rounded-xl px-3 py-3 text-base font-medium text-stone-800 hover:bg-brand-50">{link.label}</Link>
            ) : (
              <a key={link.label} href={link.href} onClick={() => setMenuOpen(false)} className="block rounded-xl px-3 py-3 text-base font-medium text-stone-800 hover:bg-brand-50">{link.label}</a>
            )
          ))}
          {!user && <Link to="/signin" onClick={() => setMenuOpen(false)} className="block rounded-xl px-3 py-3 text-base font-semibold text-brand-700">Sign in</Link>}
        </nav>
      )}
    </header>
  );
}
