import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import Header from '../../components/feature/Header';
import { useAuth } from '../../context/AuthContext';
import { deleteResellerSearch, loadResellerSearches, type ResellerSearch } from '../../charity/api';

export default function SavedSearchesPage() {
  const { user, loading } = useAuth();
  const [rows, setRows] = useState<ResellerSearch[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    loadResellerSearches()
      .then(setRows)
      .catch((err: { message?: string }) => setError(err.message ?? 'Could not load saved searches'));
  }, [user]);

  if (loading) return null;

  return (
    <div className="min-h-screen bg-[#f6f4f0]">
      <Header />
      <main className="max-w-3xl mx-auto px-4 py-8">
        <Link to="/browse" className="text-sm font-semibold text-[#1a3d2b]">Back to the rail</Link>
        <h1 className="text-2xl font-bold mt-3">Saved searches</h1>
        <p className="text-sm text-gray-600 mt-2">
          Free accounts are meant to get a daily digest. Reseller Pro is meant to get an instant alert. Neither is delivered: there is no Resend key and web push is not registered. Radius in miles is saved for later and is not used, because shops are not geocoded. Remove a search to unsubscribe.
        </p>
        {!user && (
          <p className="mt-4 text-sm">
            <Link to="/signup?next=/browse/saved" className="font-semibold text-[#1a3d2b]">Create a reseller account</Link>
            {' '}to keep searches.
          </p>
        )}
        {error && <p className="mt-4 text-sm text-red-700">{error}</p>}
        <ul className="mt-4 space-y-3">
          {user && rows.length === 0 && !error && (
            <li className="bg-white border border-gray-200 rounded-xl p-4 text-sm text-gray-600">No saved searches yet.</li>
          )}
          {rows.map((row) => (
            <li key={row.id} className="bg-white border border-gray-200 rounded-xl p-4 flex justify-between gap-3">
              <div>
                <p className="font-medium">{row.label}</p>
                <p className="text-xs text-gray-500 mt-1">
                  {[row.town, row.category, row.brand, row.size_label].filter(Boolean).join(' · ') || 'All items'}
                  {row.alerts_requested ? ' · alert requested (not sent)' : ''}
                </p>
              </div>
              <button
                type="button"
                className="text-sm text-red-700"
                onClick={() => {
                  void deleteResellerSearch(row.id).then(() => setRows((current) => current.filter((item) => item.id !== row.id)));
                }}
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      </main>
    </div>
  );
}
