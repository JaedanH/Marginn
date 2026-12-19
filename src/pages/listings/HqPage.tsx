import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import CharityShell from '../charity/CharityShell';
import { loadTeam } from '../../charity/api';
import { useCharityWorkspace } from '../../charity/useCharityWorkspace';
import { writeAuditLog } from '../../listings/auditLog';
import { giftAidClaimValue, giftAidForRole, hmrcGiftAidCsv, type GiftAidDonor, type GiftAidSale } from '../../listings/giftAid';
import { loadRemoteGiftAid } from '../../listings/giftAidRemote';
import { buildHqReport, hqComparisonCsv, practiceShops } from '../../listings/hq';
import { listingShellNotice, loadAudit, loadGiftAid, loadRoster, recordAudit, saveRoster, type AuditEvent, type PracticeRosterRow } from '../../listings/parityStore';
import { can, canReadGiftAidDonor, isStaffRole, readOnlyReason, ROLE_LABEL, type StaffRole } from '../../listings/rbac';
import { useListingWorkflow } from '../../listings/useListingWorkflow';
import { useStaffRole } from '../../listings/useStaffRole';

function money(value: number): string {
  return new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' }).format(value);
}

function download(filename: string, text: string) {
  const blob = new Blob([text], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

export default function HqPage() {
  const workflow = useListingWorkflow();
  const workspace = useCharityWorkspace();
  const staff = useStaffRole();
  const demoMode = workflow.source !== 'remote' || workspace.mode !== 'remote';
  const mappedRole: StaffRole = workspace.role === 'chain_admin'
    ? 'hq_admin'
    : isStaffRole(workspace.role ?? '')
      ? workspace.role as StaffRole
      : staff.role;
  const activeRole = demoMode ? staff.role : mappedRole;
  const readerRole = demoMode ? staff.role : (workspace.role ?? mappedRole);
  const shops = demoMode
    ? practiceShops(workflow.shopId)
    : workspace.shops.map((shop) => ({
      id: shop.id,
      name: shop.name,
      region: shop.town || workspace.organisation?.name || 'Shop',
    }));
  const [region, setRegion] = useState('all');
  const [shopId, setShopId] = useState('all');
  const [from, setFrom] = useState('2026-01-01');
  const [to, setTo] = useState('2026-12-31');
  const [query, setQuery] = useState('');
  const [audit, setAudit] = useState<AuditEvent[]>(() => loadAudit());
  const [roster, setRoster] = useState<PracticeRosterRow[]>(() => (demoMode ? loadRoster(workflow.shopId) : []));
  const [roleNote, setRoleNote] = useState<string | null>(null);
  const [gift, setGift] = useState<{ donors: GiftAidDonor[]; sales: GiftAidSale[] }>(() => (
    demoMode ? loadGiftAid(workflow.shopId) : { donors: [], sales: [] }
  ));
  useEffect(() => {
    if (demoMode) {
      setGift(loadGiftAid(workflow.shopId));
      setRoster(loadRoster(workflow.shopId));
      return;
    }
    if (!workspace.organisation?.id) return;
    let cancel = false;
    void loadRemoteGiftAid(workspace.organisation.id).then((next) => {
      if (!cancel) setGift(next);
    }).catch(() => {
      if (!cancel) setGift({ donors: [], sales: [] });
    });
    void loadTeam(workspace.organisation.id).then((rows) => {
      if (cancel) return;
      setRoster(rows.map((row) => ({
        id: row.id,
        name: row.email,
        email: row.email,
        role: row.role === 'chain_admin' ? 'hq_admin' : isStaffRole(row.role) ? row.role : 'volunteer',
        shopId: row.shop_id ?? workflow.shopId,
        region: workspace.shops.find((shop) => shop.id === row.shop_id)?.town ?? '',
      })));
    }).catch(() => {
      if (!cancel) setRoster([]);
    });
    return () => {
      cancel = true;
    };
  }, [demoMode, workflow.shopId, workspace.organisation?.id, workspace.shops]);
  const visible = shops.filter((shop) => {
    if (activeRole === 'hq_admin' || activeRole === 'trustee_readonly') return true;
    if (activeRole === 'regional_manager') return shop.region === 'South West';
    return shop.id === workflow.shopId;
  });
  const report = buildHqReport(
    visible,
    workflow.listings.map((row) => ({ ...row, shopId: row.shopId === workflow.shopId ? workflow.shopId : row.shopId })),
    gift.sales,
    { region, shopId, from, to },
  );
  const regions = ['all', ...new Set(visible.map((shop) => shop.region))];
  const visibleSales = gift.sales.filter((sale) => visible.some((shop) => shop.id === sale.shopId));
  const giftForRole = giftAidForRole(
    readerRole,
    workflow.shopId,
    gift.donors,
    visibleSales,
  );
  const claimSales = visibleSales.filter((sale) => {
    if (!sale.donorId) return true;
    const donor = gift.donors.find((row) => row.id === sale.donorId);
    if (!donor) return true;
    return canReadGiftAidDonor(readerRole, workflow.shopId, donor.shopId);
  });
  const claim = hmrcGiftAidCsv(giftForRole.donors, claimSales);
  const canExportGiftAid = claimSales.length > 0 || giftForRole.donors.length > 0 || readerRole === 'hq_admin' || readerRole === 'chain_admin';
  const filteredAudit = audit.filter((row) => {
    const haystack = `${row.actor} ${row.action} ${row.subject} ${row.detail}`.toLowerCase();
    return haystack.includes(query.trim().toLowerCase());
  });
  const banner = listingShellNotice(workflow);

  const changeRole = (id: string, role: StaffRole) => {
    if (!can(activeRole, 'change_role')) {
      setRoleNote(readOnlyReason(activeRole) ?? 'This role cannot change roles.');
      return;
    }
    const row = roster.find((item) => item.id === id);
    if (!row) return;
    const next = roster.map((item) => (item.id === id ? { ...item, role } : item));
    setRoster(next);
    saveRoster(next);
    const events = recordAudit({
      id: crypto.randomUUID(),
      at: new Date().toISOString(),
      actor: 'This browser',
      action: 'role_change',
      subject: row.name,
      detail: `Role set to ${ROLE_LABEL[role]}.`,
      shopId: row.shopId,
    });
    if (workflow.source === 'remote') {
      void writeAuditLog({
        organisationId: workflow.organisationId,
        shopId: row.shopId,
        action: 'role_change',
        subject: row.name,
        detail: `Role set to ${ROLE_LABEL[role]}.`,
      });
    }
    setAudit(events);
    setRoleNote(`${row.name} is now ${ROLE_LABEL[role]}.`);
  };

  return (
    <CharityShell notice={banner}>
      <div className="space-y-4" data-testid="hq-dashboard">
        <Link to="/shop" className="text-sm font-semibold text-[#1a3d2b]">Shop</Link>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#2d5a40]">Charity chain</p>
            <h1 className="mt-1 text-3xl font-bold tracking-tight text-[#122b1e]">HQ</h1>
          </div>
          {demoMode && (
          <label className="text-sm font-medium text-stone-700">
            Practice role
            <select className="field-input" data-testid="practice-role" value={staff.role} onChange={(event) => staff.setRole(event.target.value as StaffRole)}>
              {staff.roles.map((role) => <option key={role} value={role}>{ROLE_LABEL[role]}</option>)}
            </select>
          </label>
          )}
        </div>
        {readOnlyReason(activeRole) && <p className="rounded-[24px] bg-[#e8f2ec] px-4 py-3 text-sm text-[#122b1e]">{readOnlyReason(activeRole)}</p>}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <label className="text-sm font-medium text-stone-700">Region
            <select className="field-input" value={region} onChange={(event) => setRegion(event.target.value)}>
              {regions.map((value) => <option key={value} value={value}>{value === 'all' ? 'All regions' : value}</option>)}
            </select>
          </label>
          <label className="text-sm font-medium text-stone-700">Shop
            <select className="field-input" value={shopId} onChange={(event) => setShopId(event.target.value)}>
              <option value="all">All visible shops</option>
              {visible.map((shop) => <option key={shop.id} value={shop.id}>{shop.name}</option>)}
            </select>
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label className="text-sm font-medium text-stone-700">From
              <input className="field-input" type="date" value={from} onChange={(event) => setFrom(event.target.value)} />
            </label>
            <label className="text-sm font-medium text-stone-700">To
              <input className="field-input" type="date" value={to} onChange={(event) => setTo(event.target.value)} />
            </label>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
          {[
            ['Revenue', money(report.revenueGbp)],
            ['Listed', String(report.listed)],
            ['Active stock', String(report.active)],
            ['Sell-through', report.sellThrough == null ? '—' : `${report.sellThrough}%`],
            ['Average sale', report.averageSaleGbp == null ? '—' : money(report.averageSaleGbp)],
            ['Gift Aid', money(report.giftAidGbp)],
          ].map(([label, value]) => (
            <article key={label} className="rounded-[24px] bg-white p-4 shadow-card">
              <p className="text-xs font-semibold uppercase tracking-wide text-[#2d5a40]">{label}</p>
              <p className="mt-1 text-2xl font-bold text-[#122b1e]">{value}</p>
            </article>
          ))}
        </div>

        <section className="rounded-[24px] bg-white p-4 shadow-card">
          <div className="flex items-center justify-between gap-3">
            <h2 className="font-semibold text-[#122b1e]">Shops</h2>
            <button type="button" className="btn-secondary" disabled={!can(activeRole, 'download_report')} onClick={() => download('shop-comparison.csv', hqComparisonCsv(report))}>
              CSV
            </button>
          </div>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[36rem] text-left text-sm">
              <thead className="text-xs uppercase tracking-wide text-[#2d5a40]">
                <tr>
                  <th className="py-2 pr-3">Shop</th>
                  <th className="py-2 pr-3">Region</th>
                  <th className="py-2 pr-3">Revenue</th>
                  <th className="py-2 pr-3">Listed</th>
                  <th className="py-2 pr-3">Active</th>
                  <th className="py-2 pr-3">Sell-through</th>
                  <th className="py-2">Gift Aid</th>
                </tr>
              </thead>
              <tbody>
                {report.shops.map((row) => (
                  <tr key={row.shopId} className="border-t border-[#e8f2ec]">
                    <td className="py-2 pr-3 font-semibold text-[#122b1e]">{row.name}</td>
                    <td className="py-2 pr-3">{row.region}</td>
                    <td className="py-2 pr-3">{money(row.revenueGbp)}</td>
                    <td className="py-2 pr-3">{row.listed}</td>
                    <td className="py-2 pr-3">{row.active}</td>
                    <td className="py-2 pr-3">{row.sellThrough == null ? '—' : `${row.sellThrough}%`}</td>
                    <td className="py-2">{money(row.giftAidGbp)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section id="gift-aid" className="scroll-mt-28 rounded-[24px] bg-white p-4 shadow-card" data-testid="gift-aid">
          <h2 className="font-semibold text-[#122b1e]">Gift Aid</h2>
          <p className="mt-1 text-sm text-stone-600">
            Claim value is 25% of net proceeds. The CSV matches the Charities Online donations schedule. Amount is the net proceeds, not the 25%. Marginn does not submit the claim.
          </p>
          <ul className="mt-3 space-y-2 text-sm">
            {gift.sales.filter((sale) => visible.some((shop) => shop.id === sale.shopId)).length === 0 && (
              <li className="rounded-2xl border border-dashed border-[#a3cbb3] p-3 text-stone-600">
                No Gift Aid sales are ready for this shop yet. Mark a priced item as Gift Aid and link the donor declaration.
              </li>
            )}
            {gift.sales.filter((sale) => visible.some((shop) => shop.id === sale.shopId)).map((sale) => {
              const donor = gift.donors.find((row) => row.id === sale.donorId);
              const showDonor = donor != null && canReadGiftAidDonor(readerRole, workflow.shopId, donor.shopId);
              return (
                <li key={sale.id} className="rounded-2xl border border-[#d0e5d8] p-3">
                  <p className="font-semibold text-[#122b1e]">{sale.listingTitle}</p>
                  <p className="text-stone-600">
                    {showDonor && donor ? `${donor.firstName} ${donor.lastName}` : 'Donor details stay with that shop and HQ'} · {money(sale.netProceedsGbp)} · Gift Aid {money(giftAidClaimValue(sale.netProceedsGbp))} · {sale.notified ? 'Donor told' : 'Donor not told'}
                  </p>
                </li>
              );
            })}
          </ul>
          {claim.rejected.length > 0 && (
            <ul className="mt-3 space-y-1 text-sm text-[#122b1e]">
              {claim.rejected.map((row) => <li key={row}>{row}</li>)}
            </ul>
          )}
          <button
            type="button"
            className="btn-primary mt-4 w-full"
            data-testid="gift-aid-export"
            disabled={!can(activeRole, 'download_report') || !canExportGiftAid}
            onClick={() => download('hmrc-gift-aid-claim.csv', claim.csv)}
          >
            HMRC Gift Aid claim CSV
          </button>
          {!canExportGiftAid && (
            <p className="mt-2 text-sm text-stone-600">Donor names and addresses are limited to that shop’s staff and HQ.</p>
          )}
        </section>

        <section id="roles" className="scroll-mt-28 rounded-[24px] bg-white p-4 shadow-card">
          <h2 className="font-semibold text-[#122b1e]">Roles</h2>
          <ul className="mt-3 space-y-3">
            {roster.length === 0 && (
              <li className="text-sm text-stone-600">No staff are listed for this shop yet.</li>
            )}
            {roster.map((row) => (
              <li key={row.id} className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_auto] sm:items-center">
                <div>
                  <p className="font-semibold text-[#122b1e]">{row.name}</p>
                  <p className="text-sm text-stone-600">{row.email}</p>
                </div>
                <select
                  className="field-input sm:w-48"
                  value={row.role}
                  disabled={!can(activeRole, 'change_role')}
                  onChange={(event) => changeRole(row.id, event.target.value as StaffRole)}
                >
                  {staff.roles.map((role) => <option key={role} value={role}>{ROLE_LABEL[role]}</option>)}
                </select>
              </li>
            ))}
          </ul>
          {roleNote && <p className="mt-3 text-sm text-[#122b1e]" role="status">{roleNote}</p>}
        </section>

        <section className="rounded-[24px] bg-white p-4 shadow-card" data-testid="audit-log">
          <h2 className="font-semibold text-[#122b1e]">Audit log</h2>
          <input className="field-input" placeholder="Search approvals, prices, exports, delists, roles" value={query} onChange={(event) => setQuery(event.target.value)} />
          {filteredAudit.length === 0 ? (
            <p className="mt-3 text-sm text-stone-500">No matching events on this browser yet.</p>
          ) : (
            <ul className="mt-3 space-y-2">
              {filteredAudit.map((row) => (
                <li key={row.id} className="text-sm text-stone-700">
                  <span className="font-semibold text-[#122b1e]">{row.action.replace('_', ' ')}</span>
                  {' · '}{row.subject}{' · '}{row.detail}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </CharityShell>
  );
}
