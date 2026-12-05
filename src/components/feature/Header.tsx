import { useState, useRef, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';

export default function Header() {
  const navigate = useNavigate();
  const { user, profile, signOut } = useAuth();
  const { showToast } = useToast();
  const [dropdownOpen, setDropdownOpen] = useState(false);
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
    await signOut();
    showToast('Signed out', 'success');
    navigate('/');
  };

  return (
    <header className="bg-white border-b border-gray-200 sticky top-0 z-50">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex justify-between items-center h-16">
          <Link to="/" className="text-2xl font-bold tracking-tight" style={{ color: '#1a3d2b' }}>
            Marginn
          </Link>
          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-gray-700">
            <a href="/#how" className="hover:text-black">How it works</a>
            <a href="/#pricing" className="hover:text-black">Pricing</a>
            <Link to="/shop" className="hover:text-black">Pricing floor</Link>
            <Link to="/browse" className="hover:text-black">Live rail</Link>
          </nav>
          <div className="flex items-center gap-3">
            {charityPlan && (
              <span className="hidden sm:inline text-xs font-semibold text-[#1a3d2b] bg-[#1a3d2b]/10 px-3 py-1.5 rounded-full">
                £29 / shop
              </span>
            )}
            {user ? (
              <div className="relative" ref={dropdownRef}>
                <button
                  type="button"
                  onClick={() => setDropdownOpen(!dropdownOpen)}
                  className="w-9 h-9 rounded-full bg-[#1a3d2b] text-white text-sm font-bold"
                >
                  {userInitial}
                </button>
                {dropdownOpen && (
                  <div className="absolute right-0 top-11 bg-white border border-gray-100 rounded-xl shadow-lg py-2 min-w-[200px] z-50">
                    <p className="px-4 py-2 text-xs text-gray-500 truncate">{user.email}</p>
                    <Link to="/shop" onClick={() => setDropdownOpen(false)} className="block px-4 py-2 text-sm hover:bg-gray-50">Pricing floor</Link>
                    <Link to="/shop/history" onClick={() => setDropdownOpen(false)} className="block px-4 py-2 text-sm hover:bg-gray-50">Priced items</Link>
                    <Link to="/shop/team" onClick={() => setDropdownOpen(false)} className="block px-4 py-2 text-sm hover:bg-gray-50">Team</Link>
                    <Link to="/pricing" onClick={() => setDropdownOpen(false)} className="block px-4 py-2 text-sm hover:bg-gray-50">Plans</Link>
                    <button type="button" onClick={() => void handleSignOut()} className="w-full text-left px-4 py-2 text-sm text-red-600 hover:bg-red-50">
                      Sign out
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <>
                <Link to="/signin" className="text-sm font-medium text-[#1a3d2b] px-3 py-2">Sign in</Link>
                <Link to="/signup" className="bg-[#1a3d2b] text-white text-sm font-medium px-4 py-2 rounded-md">
                  Free pilot
                </Link>
              </>
            )}
          </div>
        </div>
      </div>
    </header>
  );
}
