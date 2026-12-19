import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  Camera,
  ChevronDown,
  ClipboardCheck,
  LayoutDashboard,
  Menu,
  Store,
  Tags,
  X,
  type LucideIcon,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useListingWorkflow } from '../../listings/useListingWorkflow';
import { useStaffRole } from '../../listings/useStaffRole';
import { bundleAttention } from '../../outfits/bundles';
import { loadBundles } from '../../outfits/store';

interface NavItem {
  to: string;
  label: string;
}

interface NavGroup {
  id: string;
  label: string;
  icon: LucideIcon;
  items: NavItem[];
}

const groups: NavGroup[] = [
  {
    id: 'listings',
    label: 'Listings',
    icon: Tags,
    items: [
      { to: '/shop#listings', label: 'Recent listings' },
      { to: '/shop/qc', label: 'QC queue' },
      { to: '/shop/bulk', label: 'Bulk upload' },
      { to: '/shop/labels', label: 'SKU labels' },
    ],
  },
  {
    id: 'selling',
    label: 'Selling',
    icon: Store,
    items: [
      { to: '/shop/channels', label: 'Marketplaces and exports' },
      { to: '/shop/outfits', label: 'Outfit bundles' },
      { to: '/shop/strategies', label: 'Repricing and strategies' },
    ],
  },
  {
    id: 'charity',
    label: 'Charity and HQ',
    icon: LayoutDashboard,
    items: [
      { to: '/shop/hq', label: 'HQ dashboard' },
      { to: '/shop/hq#gift-aid', label: 'Gift Aid' },
      { to: '/shop/hq#roles', label: 'Roles and audit log' },
    ],
  },
  {
    id: 'floor',
    label: 'Shop floor',
    icon: ClipboardCheck,
    items: [
      { to: '/shop/history', label: 'Priced items' },
      { to: '/shop/shops', label: 'Shops' },
      { to: '/shop/team', label: 'Team' },
      { to: '/shop/reservations', label: 'Holds' },
      { to: '/shop/insights', label: 'Insights' },
      { to: '/shop/fulfilment', label: 'Pick and post' },
      { to: '/shop/ebay', label: 'eBay connection' },
      { to: '/pricing', label: 'Plans' },
    ],
  },
];

function pathOf(to: string): string {
  return to.split('#')[0] || '/';
}

function hashOf(to: string): string {
  const hash = to.split('#')[1];
  return hash ? `#${hash}` : '';
}

function itemActive(to: string, pathname: string, hash: string): boolean {
  const path = pathOf(to);
  const fragment = hashOf(to);
  if (fragment === '#listings') {
    return (pathname === '/shop' && hash === '#listings') || pathname.startsWith('/shop/listings/');
  }
  if (fragment) return pathname === path && hash === fragment;
  if (path === '/shop/qc') return pathname === '/shop/qc' || pathname.startsWith('/shop/qc/');
  if (path === '/shop/hq') return pathname === '/shop/hq' && hash === '';
  if (path === '/shop') return pathname === '/shop' && hash === '';
  return pathname === path || pathname.startsWith(`${path}/`);
}

function groupHasActive(group: NavGroup, pathname: string, hash: string): boolean {
  return group.items.some((item) => itemActive(item.to, pathname, hash));
}

export default function CharityShell({
  notice,
  children,
}: {
  notice: string | null;
  children: React.ReactNode;
}) {
  const { user } = useAuth();
  const staff = useStaffRole();
  const workflow = useListingWorkflow();
  const location = useLocation();
  const [open, setOpen] = useState(false);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({
    listings: true,
    selling: true,
    charity: true,
    floor: false,
  });
  const attention = workflow.attention.qcCount + workflow.attention.failureCount + bundleAttention(loadBundles()).length;

  useEffect(() => {
    setOpen(false);
    setExpanded((current) => {
      const next = { ...current };
      for (const group of groups) {
        if (groupHasActive(group, location.pathname, location.hash)) next[group.id] = true;
      }
      return next;
    });
  }, [location.pathname, location.hash]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = previous;
    };
  }, [open]);

  const sidebar = (
    <nav className="space-y-2" aria-label="Shop sections" data-testid="shop-sidebar">
      {groups.map((group) => {
        const Icon = group.icon;
        const shown = expanded[group.id] !== false;
        return (
          <section key={group.id} className="rounded-[24px] bg-white p-2 shadow-card">
            <button
              type="button"
              className="flex w-full items-center justify-between gap-2 rounded-2xl px-3 py-2.5 text-left text-sm font-semibold text-[#122b1e]"
              aria-expanded={shown}
              onClick={() => setExpanded((current) => ({ ...current, [group.id]: !shown }))}
            >
              <span className="flex items-center gap-2">
                <Icon className="h-4 w-4 text-[#2d5a40]" aria-hidden="true" />
                {group.label}
              </span>
              <ChevronDown className={`h-4 w-4 text-[#2d5a40] transition-transform duration-200 ${shown ? 'rotate-180' : ''}`} aria-hidden="true" />
            </button>
            <div className={`grid transition-[grid-template-rows] duration-200 ease-out ${shown ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'}`}>
              <div className="overflow-hidden">
                <ul className="space-y-1 px-1 pb-1">
                  {group.items.map((item) => {
                    const active = itemActive(item.to, location.pathname, location.hash);
                    return (
                      <li key={item.to}>
                        <Link
                          to={item.to}
                          className={`block rounded-xl px-3 py-2.5 text-sm font-medium ${
                            active ? 'bg-[#1a3d2b] text-white' : 'text-[#1a3d2b] hover:bg-[#e8f2ec]'
                          }`}
                          aria-current={active ? 'page' : undefined}
                          onClick={() => setOpen(false)}
                        >
                          {item.label}
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </div>
            </div>
          </section>
        );
      })}
    </nav>
  );

  return (
    <div className="min-h-screen overflow-x-hidden bg-paper text-stone-900">
      <header className="sticky top-0 z-40 border-b border-[#d0e5d8] bg-white/95 backdrop-blur print:hidden" data-testid="shop-topbar">
        <div className="mx-auto flex max-w-6xl items-center gap-2 px-3 py-2.5 md:px-4">
          <button
            type="button"
            className="inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-[#e8f2ec] text-[#1a3d2b] md:hidden"
            aria-label="Open menu"
            aria-expanded={open}
            data-testid="shop-menu"
            onClick={() => setOpen(true)}
          >
            <Menu className="h-5 w-5" aria-hidden="true" />
          </button>
          <Link to="/shop" className="text-lg font-bold tracking-tight text-[#1a3d2b]">Marginn</Link>
          <div className="ml-auto flex items-center gap-2">
            <span className="max-w-[9rem] truncate rounded-full bg-[#e8f2ec] px-2.5 py-1 text-xs font-semibold text-[#1a3d2b]" data-testid="role-indicator">
              {staff.label}
            </span>
            {user ? (
              <span className="hidden max-w-[12rem] truncate text-sm text-stone-500 sm:inline">{user.email}</span>
            ) : (
              <Link to="/signin" className="text-sm font-semibold text-[#1a3d2b]">Sign in</Link>
            )}
          </div>
        </div>
        <nav className="mx-auto grid max-w-6xl grid-cols-3 gap-2 px-3 pb-3 md:px-4" aria-label="Main">
          <TopLink to="/shop" label="Overview" icon={LayoutDashboard} active={location.pathname === '/shop' && location.hash !== '#scan' && location.hash !== '#listings'} />
          <TopLink to="/shop#scan" label="Scan" icon={Camera} active={location.pathname === '/shop' && location.hash === '#scan'} />
          <TopLink to="/shop/qc" label="QC" icon={ClipboardCheck} active={location.pathname.startsWith('/shop/qc')} count={attention} />
        </nav>
      </header>

      {notice && (
        <div className="border-b border-[#d0e5d8] bg-[#e8f2ec]">
          <p className="mx-auto max-w-6xl px-4 py-3 text-sm text-[#122b1e]">{notice}</p>
        </div>
      )}

      <div className="mx-auto flex max-w-6xl items-start gap-4 px-3 py-4 md:px-4">
        <aside className="sticky top-28 hidden max-h-[calc(100vh-8rem)] w-60 shrink-0 overflow-y-auto md:block print:hidden">
          {sidebar}
        </aside>
        <main className="min-w-0 flex-1">{children}</main>
      </div>

      {open && (
        <div className="fixed inset-0 z-50 md:hidden" role="presentation">
          <button type="button" className="absolute inset-0 bg-[#122b1e]/40" aria-label="Close menu" onClick={() => setOpen(false)} />
          <div
            className="absolute inset-y-0 left-0 flex w-[min(18rem,calc(100vw-2.5rem))] flex-col bg-[#f6f4f0] shadow-card"
            role="dialog"
            aria-modal="true"
            aria-label="Shop menu"
            data-testid="shop-drawer"
          >
            <div className="flex items-center justify-between px-4 py-3">
              <p className="text-sm font-semibold text-[#122b1e]">Menu</p>
              <button type="button" className="inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-white text-[#1a3d2b]" aria-label="Close menu" onClick={() => setOpen(false)}>
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-6">{sidebar}</div>
          </div>
        </div>
      )}
    </div>
  );
}

function TopLink({
  to,
  label,
  icon: Icon,
  active,
  count = 0,
}: {
  to: string;
  label: string;
  icon: LucideIcon;
  active: boolean;
  count?: number;
}) {
  return (
    <Link
      to={to}
      className={`inline-flex min-h-11 min-w-0 items-center justify-center gap-1.5 rounded-full px-2 text-sm font-semibold ${
        active ? 'bg-[#1a3d2b] text-white' : 'bg-[#e8f2ec] text-[#1a3d2b]'
      }`}
      aria-current={active ? 'page' : undefined}
    >
      <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
      <span className="truncate">{label}</span>
      {count > 0 && (
        <span className={`rounded-full px-1.5 text-xs ${active ? 'bg-white text-[#1a3d2b]' : 'bg-[#1a3d2b] text-white'}`}>{count}</span>
      )}
    </Link>
  );
}
