import { useState } from 'react';
import CharityShell from './CharityShell';
import { useCharityWorkspace } from '../../charity/useCharityWorkspace';
import { supabaseFunctionUrl } from '../../lib/supabaseFunctions';
import { edgeFunctionAuthHeaders } from '../../supabaseClient';

/**
 * Shop eBay connection. Sandbox only in this build.
 * The OAuth redirect is the ebay-oauth-callback edge function, registered as an eBay RuName.
 */
export default function EbayConnectPage() {
  const workspace = useCharityWorkspace();
  const [note, setNote] = useState('Not connected. Sandbox is the default. Nothing is published until a sandbox user consents.');

  return (
    <CharityShell notice={workspace.notice}>
      <h1 className="text-2xl font-bold">eBay sandbox</h1>
      <p className="text-sm text-gray-600 mt-2 max-w-2xl">
        Each shop connects its own eBay account. This build talks to eBay’s Sell APIs (Inventory, Offer publish, Fulfillment) and stays on the sandbox unless the owner sets EBAY_ENV=production and EBAY_ALLOW_PRODUCTION=true. It does not scrape eBay pages.
      </p>
      <ol className="mt-4 text-sm text-gray-700 list-decimal pl-5 space-y-2 max-w-2xl">
        <li>Create a sandbox keyset in the eBay developer portal and a RuName whose auth accepted URL is <span className="font-mono text-xs">https://&lt;project-ref&gt;.supabase.co/functions/v1/ebay-oauth-callback</span>.</li>
        <li>Scopes: sell.inventory, sell.account, sell.fulfillment. Notification subscriptions are optional and not turned on here.</li>
        <li>Put EBAY_CLIENT_ID, EBAY_CLIENT_SECRET, and EBAY_RUNAME in Supabase Edge secrets. Leave EBAY_ENV unset or set it to sandbox.</li>
      </ol>
      <p className="mt-4 text-sm font-medium">{note}</p>
      <button
        type="button"
        className="mt-3 bg-[#1a3d2b] text-white text-sm font-semibold px-4 py-2 rounded-md"
        onClick={() => {
          void (async () => {
            try {
              const headers = await edgeFunctionAuthHeaders();
              const response = await fetch(supabaseFunctionUrl('ebay-sell'), { headers });
              const body = await response.json() as { note?: string; mode?: string; authorizeUrl?: string };
              setNote(body.note ?? `eBay mode ${body.mode ?? 'unknown'}.`);
              if (body.authorizeUrl) window.location.assign(body.authorizeUrl);
            } catch {
              setNote('eBay sandbox was not reached. The Marginn listing still works. No scrape was attempted.');
            }
          })();
        }}
      >
        Connect sandbox account
      </button>
    </CharityShell>
  );
}
