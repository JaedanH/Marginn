import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import Header from '../../components/feature/Header';
import Footer from '../../components/feature/Footer';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { supabaseFunctionUrl } from '../../lib/supabaseFunctions';
import { loadMyMemberships, schemaMissing } from '../../charity/api';

const STRIPE_CHECKOUT_URL = supabaseFunctionUrl('stripe-checkout');

export default function PricingPage() {
  const navigate = useNavigate();
  const { user, profile } = useAuth();
  const { showToast } = useToast();
  const [seats, setSeats] = useState(1);
  const [organisationId, setOrganisationId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!user) return;
    loadMyMemberships()
      .then((rows) => {
        const admin = rows.find((row) => row.user_id === user.id && row.role === 'chain_admin');
        setOrganisationId(admin?.organisation_id ?? null);
      })
      .catch((err) => {
        if (!schemaMissing(err as { message?: string; code?: string })) {
          console.warn(err);
        }
      });
  }, [user]);

  const startCheckout = async () => {
    if (!user) {
      navigate('/signup');
      return;
    }
    setLoading(true);
    try {
      const res = await fetch(STRIPE_CHECKOUT_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          plan: 'charity_shop',
          shop_seats: seats,
          organisation_id: organisationId,
          user_id: user.id,
          user_email: user.email,
          success_url: `${window.location.origin}/shop?payment_success=1&plan=charity_shop&session_id={CHECKOUT_SESSION_ID}`,
          cancel_url: `${window.location.origin}/pricing`,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? 'Could not start checkout');
      if (data.url) window.location.href = data.url;
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Something went wrong', 'error');
    } finally {
      setLoading(false);
    }
  };

  const monthly = seats * 29;

  return (
    <div className="min-h-screen flex flex-col bg-white">
      <Header />
      <main className="flex-1 max-w-3xl mx-auto px-4 py-16">
        <p className="text-xs font-semibold uppercase tracking-widest text-[#1a3d2b]">Charity shops</p>
        <h1 className="text-4xl font-bold mt-2">£29 per shop, each month</h1>
        <p className="text-gray-600 mt-3">
          Unlimited pricing. Not per scan, and not per listing. The free pilot is one shop with no card.
          {profile?.plan === 'charity_shop' ? ' This account already has the shop plan.' : ''}
        </p>

        <div className="mt-8 border border-gray-200 rounded-2xl p-6">
          <label className="text-sm font-medium">
            Shops to pay for
            <input
              type="number"
              min={1}
              max={50}
              value={seats}
              onChange={(event) => setSeats(Math.min(50, Math.max(1, Number(event.target.value) || 1)))}
              className="mt-1 block w-28 border border-gray-300 rounded-md px-3 py-2"
            />
          </label>
          <p className="text-3xl font-bold mt-4">£{monthly}<span className="text-base font-medium text-gray-500"> / month</span></p>
          <p className="text-sm text-gray-500 mt-1">£29 × {seats} shop{seats === 1 ? '' : 's'}. Stripe quantity, same checkout as before.</p>
          {!organisationId && user && (
            <p className="text-sm text-amber-800 mt-3">
              Set up the charity before paying if you want the seats attached to the shop. You can still pay now and the seat count is stored on your account.
            </p>
          )}
          <button
            type="button"
            onClick={() => void startCheckout()}
            disabled={loading}
            className="mt-5 bg-[#1a3d2b] text-white font-semibold px-5 py-3 rounded-md disabled:opacity-50"
          >
            {loading ? 'Opening checkout…' : user ? 'Continue to checkout' : 'Create a free pilot first'}
          </button>
        </div>

        <ul className="mt-8 space-y-2 text-sm text-gray-700">
          <li>Rail price aimed at a sale in about two weeks, separate from the online estimate.</li>
          <li>Send-online flag when a piece should not sit on the rail.</li>
          <li>Printable tickets from one item or a whole bag.</li>
          <li>Optional Gift Aid flag and donor reference. 25p per £1 if the donation is eligible.</li>
          <li>CSV export for tills such as Cybertill, Kudos, and Tengo.</li>
        </ul>
      </main>
      <Footer />
    </div>
  );
}
