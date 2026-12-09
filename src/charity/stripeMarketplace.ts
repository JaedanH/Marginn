import { supabaseFunctionUrl } from '../lib/supabaseFunctions';
import { edgeFunctionAuthHeaders } from '../supabaseClient';

export type TestCheckoutResult = {
  url: string | null;
  note: string;
  applicationFeePence: number | null;
};

/** Opens nothing by itself. Returns a Stripe test Checkout URL only when the edge function accepts an sk_test_ key. */
export async function startMarketplaceTestCheckout(input: {
  priceGbp: number;
  postageGbp: number;
  commissionRate: number;
}): Promise<TestCheckoutResult> {
  try {
    const headers = await edgeFunctionAuthHeaders();
    const response = await fetch(supabaseFunctionUrl('stripe-marketplace-checkout'), {
      method: 'POST',
      headers,
      body: JSON.stringify({
        price_gbp: input.priceGbp,
        postage_gbp: input.postageGbp,
        commission_rate: input.commissionRate,
        success_url: `${window.location.origin}/shop/fulfilment`,
        cancel_url: window.location.href,
      }),
    });
    const body = await response.json() as {
      url?: string | null;
      note?: string;
      error?: string;
      application_fee_pence?: number;
    };
    return {
      url: body.url ?? null,
      note: body.note ?? body.error ?? 'Test checkout was not created.',
      applicationFeePence: body.application_fee_pence ?? null,
    };
  } catch {
    return {
      url: null,
      note: 'Stripe test checkout was not reached. No charge was made. Non-test keys are refused by the function.',
      applicationFeePence: null,
    };
  }
}
