# Charity shop pivot

Audit of Marginn as it works today, and the shop-floor product built on top of it.

Marginn was a tool for individual clothing resellers: photograph an item, identify it, compare Vinted, Depop, and eBay, then show net profit and a max buy price. The charity version is for shop staff and volunteers. It prices a donation for the rail, flags pieces to send online, prints a ticket, and exports a CSV for the till the shop already uses. It does not list items on marketplaces. Listing platforms (Thriftify, Listopia, Listing Monster, Shopfront) already cover that job.

Nothing in this document was applied to the live Supabase project or to Vercel.

## What is real, and what is not

### Photo identification — real, when the key is set

`supabase/functions/analyse-item` sends one to three photos to Anthropic (`claude-sonnet-4-20250514`) and asks for brand, sub-brand, condition, item type, style, category, colour, gender, era, and size. Results can be reused from `scan_identification_cache` for 48 hours by image fingerprint.

If `ANTHROPIC_API_KEY` is missing, identification does not run. There is no silent fake brand.

`src/pages/scan/components/ImageUpload.tsx` is a leftover from the Readdy export. It is not imported. Its “analysis” waits 2.5 seconds and returns a hard-coded Nike Air Jordan 1 with invented Vinted, Depop, and eBay averages. The charity floor does not use it.

### Marketplace prices — real calls, with hard-coded fallbacks

| Source | What the code does |
| --- | --- |
| eBay sold | eBay Finding API (`findCompletedItems`) and Browse API when `EBAY_APP_ID` and `EBAY_CERT_ID` are set. Thin sold-comp counts suppress the displayed resale (`insufficient_sold_data`). |
| Vinted and Depop | ScrapingBee fetches the search page (`SCRAPINGBEE_API_KEY`). Prices are read with Claude vision, then an HTML regex fallback. |
| Brand table | If live prices are missing, `resolveResaleGbp` uses `brands.ebay_min/max`, then Vinted, then Depop, times a condition multiplier. The `brands` table is not created in this repo’s migrations. It is expected to already exist in Supabase. |
| Last resort | `baseline_resale_gbp`, default **£40**, times the condition multiplier, and never below £15. `used_fallback_resale` is a confusing name: it is also true when the figure came from live Vinted or Depop rather than eBay. |

Reseller economics are constants in the edge function and in `src/lib/scanEconomics.ts`: 12% platform fee, £4 shipping, £10 buffer. Max buy and net profit are derived from those. They are not marketplace data.

The charity floor does not show max buy or net profit. It only treats a marketplace average as an online estimate when that platform’s `scraped` flag is true. The £40 baseline is dropped on purpose.

### Auth — real Supabase Auth, closed by an allowlist

Sign-up, sign-in, and password reset use Supabase Auth. A profile row is created by `handle_new_user` (plan `free`, 5 scans, referral code).

`src/lib/authAllowlist.ts` refuses every email except `jaedanhug@gmail.com` unless `VITE_AUTH_ALLOWLIST_EMAILS` is set or `VITE_AUTH_ALLOWLIST_OFF=true`. The check is in the browser bundle. It is not a server lock.

`VITE_PUBLIC_COMING_SOON=true` sends anonymous visitors to `/waitlist`.

### Supabase tables and edge functions

Migrations in `supabase/migrations/` alter tables that were created outside this repo (`profiles`, `scans`, and others). They are not a full schema dump.

Tables the app actually uses include `profiles`, `scans`, `listing_cache`, `scan_identification_cache`, `referrals`, `waitlist`, `saved_items`, `partner_shops`, `processed_stripe_sessions`, `rate_limits`, and `brands` (read by the edge function, not created here).

Row level security on `scans` is owner-scoped for `authenticated`. There is no `anon` read policy. The landing-page impact query therefore returns nothing to a signed-out visitor, and the counters stay at zero. Logged-in users only see their own rows, so the “community” total is one person’s scans.

`20260522120000_partner_shops_portal.sql` added a single-owner `partner_shops` row, `profiles.role` (`user` or `partner`), and `scans.partner_shop_id`. A partner can see scans tagged with their shop. There is no chain, no volunteer invite, and no self-serve setup. Someone has to set `role` and `partner_shop_id` in the database. A later migration re-created owner-only scan policies alongside the partner policies. Permissive policies are OR’d, so both can apply. The partner portal is a dashboard of reseller scans, not a pricing tool.

Edge functions under `supabase/functions/`:

- `analyse-item` — vision, marketplaces, reseller margin, scan insert
- `authenticate-item`, `score-comparables` — extra reseller checks
- `stripe-checkout`, `stripe-success`, `stripe-cancel`, `stripe-webhook` — Checkout and plan updates
- `delete-account`, `build-whitelist`, `db-webhook-receiver`

`analyse-item` now accepts `charity_floor: true`. That path still identifies and looks up prices, and it skips the reseller `scans` and `listing_cache` inserts so a charity photo is not stored as a flip.

### Payments — real Stripe, prices hard-coded in the function

`stripe-checkout` creates a Checkout Session with `STRIPE_SECRET_KEY`. Amounts are in the function, not Stripe Price IDs:

- Drop In £3 one-off (10 scans)
- Scout £9.99/month (75 scans)
- Trader £19.99/month (unlimited)
- Pro £34.99/month
- **Charity shop £29 per shop / month** (new), quantity = number of shops

`stripe-success` and the webhook share `applyPaidCheckoutFromSession`, which writes `profiles.plan` and scan quota. Charity checkout also sets `profiles.charity_shop_seats` and, when the payer is a chain admin, `charity_organisations.plan` and `paid_shop_seats`. No Stripe keys are in the repo.

The free reseller tier is 5 scans. Charity pricing does not use that quota. The pilot is one shop and unlimited floor pricing, with no card.

### Landing impact counters — a real query and invented maths

`ImpactStrip` used to select every `scans.decision` and `profit_gbp`.

- Items = rows with `decision === 'BUY'`
- CO₂ = items × **22 kg**
- Trees = CO₂ / 21
- “Profit generated” = sum of `profit_gbp`

`/impact` uses the same 22 kg factor and also items × 2.5 “years”. The partner portal uses **2.1 kg** per scan. None of these are measured. The about page used to show a hard-coded **124** brands.

The public strip now calls `charity_public_impact()`, which returns only an item count and a shop count. CO₂ is still labelled as a 22 kg model. If the function is not in the database yet, the strip shows “—” rather than a zero that looks like a measurement. Takings are not published, because a single shop’s total would be visible.

### Other hard-coded UI

- The old hero phone showed Stone Island, £95 resale, £67 net profit, £25 max buy. That was a picture, not a scan.
- “Trusted by Depop and Vinted sellers” was icons, not a partnership.
- Landing plan cards did not call Stripe. `/pricing` does.
- `src/pages/scan/page.tsx` still contains `MOCK_BOUGHT_ITEMS` for the reseller bought-items panel.
- Firebase is in `package.json` and is not imported.

## Architecture today

```text
Browser (Vite, React, TypeScript, Tailwind, React Router)
  src/lib/supabaseFunctions.ts  →  Supabase Edge Functions
  src/supabaseClient.ts         →  Postgres via the Data API, RLS on

Edge
  analyse-item  → Anthropic, eBay, ScrapingBee, brands, scans
  stripe-*      → Stripe, profiles

Hosting
  Frontend: Vercel (marginn-dev.vercel.app). The repo was generated in Readdy;
  GitHub is the bridge (see READDY_MIGRATION_NOTES.md).
  Data and functions: Supabase. Secrets stay in Supabase, not in Vite.
```

The reseller screens (`/scan`, `/dashboard`, `/reseller`) are still in the build. The public home page and the new `/shop` routes are the charity product.

## Charity shop product

### Floor loop

`/shop` is the shift: photo, confirm, print, next item.

1. Optional photo. “Read the photo” calls `identifyCharityItem` → `analyse-item` with `charity_floor: true`.
2. The volunteer confirms category, brand, style, and condition. If identification is unavailable, those fields stay empty. Nothing is invented.
3. **Rail price** comes from `src/charity/pricingGuide.ts`. It is a fixed whole-pound band for a sale in about two weeks (for example jeans in good condition are £8, range £6–£10). The label on screen says it is a guide, not a live sold price.
4. **Estimated online price** is separate. It is the median of eBay, Vinted, and Depop averages that were actually scraped. If none were scraped, the figure is “Not available”.
5. **Send online** when that live estimate is at least £25, or when the brand is on a short list of labels charity rails often underprice (Barbour, Stone Island, and similar). A brand match without a live price does not show a number.
6. Optional **Gift Aid**: a flag and a donor reference (80 characters). If the flag is on, the screen shows 25p per £1 of the rail price as a claim. It is not added to the ticket. Eligibility is the shop’s to confirm.
7. **Print ticket** for the item in front of them, or every ticket in the bag. **Next item** saves and clears the form.
8. **Download CSV** for Cybertill, Kudos, Tengo, or any till that can import a file. Columns include `rail_price_gbp` and, separately, `online_value_gbp` (blank when there is no live price), `send_online`, `gift_aid`, and `donor_reference`. Marginn does not take payment and does not post the listing.

Practice mode (signed out, or signed in before the migration exists) keeps the bag in `sessionStorage` and says so. It is not written to a charity.

### Shops, chains, and staff

Migration `supabase/migrations/20261205150000_charity_shop_accounts.sql`:

- `charity_organisations` — the charity. `plan` is `none` (free pilot, one shop) or `charity_shop`. `paid_shop_seats` is how many shops the subscription covers.
- `charity_shops` — branches. A trigger blocks inserts past the seat limit.
- `charity_memberships` — `chain_admin`, `shop_manager`, `volunteer`. Invites store an email and no user id. `charity_accept_my_invites()` links them when that person signs up, matching `auth.users.email`, not editable user metadata.
- `charity_pricing_sessions` — one bag or sitting.
- `charity_priced_items` — the history. Rail price, online value, send-online flag, Gift Aid, donor reference.

RLS is on all five tables. Helpers live in the `private` schema so PostgREST does not expose them. Volunteers price and read their shop. Managers invite. Chain admins add shops and billing seats. Plan and seat changes from the browser are rejected; checkout uses the service role.

`/shop/setup` creates the charity, the first shop, and the admin. `/shop/shops` and `/shop/team` manage the rest. `/shop/history` is the shop’s priced items, with CSV and reprint.

### Pricing

| | |
| --- | --- |
| Free pilot | £0, one shop, unlimited floor pricing, no card |
| Paid | £29 per shop per month, unlimited pricing, Checkout quantity = number of shops |

Reseller plans are unchanged in `stripe-checkout` for existing subscribers.

## What is still a placeholder

- Rail bands are a shared guide in code, not each shop’s own price list, and not sold prices.
- The premium-brand list is a hint. It is not a valuation.
- Online prices appear only after Anthropic, eBay, and ScrapingBee keys are set and `analyse-item` is redeployed. Until then the floor says identification is unavailable and leaves the online figure blank.
- Gift Aid is a flag and a 25p calculation. It does not submit a claim to HMRC.
- CSV is a file download. There is no Cybertill, Kudos, or Tengo API.
- Practice mode is this browser only.
- The reseller scan page, dashboard, and max-buy maths are still in the repo. They are not the home page.
- Impact CO₂ remains a labelled model.
- `tools/deploy-parts/` is an old copy of the edge function and was not updated.

## What you need to do before it is live

Do this yourself. This change set does not run SQL against production, does not change Vercel, and does not contain secrets.

1. **Supabase SQL.** In the SQL editor, run `supabase/migrations/20261205150000_charity_shop_accounts.sql` after the existing migrations. Confirm with the table list: `charity_organisations`, `charity_shops`, `charity_memberships`, `charity_pricing_sessions`, `charity_priced_items`, and `profiles.charity_shop_seats`.
2. **Auth.** Set `VITE_AUTH_ALLOWLIST_OFF=true` on Vercel, or put shop emails in `VITE_AUTH_ALLOWLIST_EMAILS`. Leave `VITE_PUBLIC_COMING_SOON` unset. In Supabase Auth, allow sign-ups, and add the Vercel URL to the redirect allow list.
3. **Frontend env (Vercel, not git).** `VITE_PUBLIC_SUPABASE_URL`, `VITE_PUBLIC_SUPABASE_ANON_KEY`. Redeploy the frontend after this branch is merged. `npm run build` is the production build.
4. **Edge secrets (Supabase, already the right place).** `ANTHROPIC_API_KEY` (identification), `EBAY_APP_ID` and `EBAY_CERT_ID` (eBay sold), `SCRAPINGBEE_API_KEY` (Vinted and Depop), `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET` (the £29 plan), `SUPABASE_SERVICE_ROLE_KEY`. Optional `IMGBB_API_KEY` if you want a hosted image URL on the row.
5. **Redeploy functions** that changed: `analyse-item`, `stripe-checkout`, `stripe-success`, and `stripe-webhook` (it imports the shared checkout apply). `supabase functions deploy` those four. Do not put the service role or Stripe secret in Vite.
6. **CORS.** `EDGE_EXTRA_ALLOWED_ORIGINS` must include `https://marginn-dev.vercel.app` and any preview origin, or the browser will be blocked calling the functions.
7. **Stripe.** No new Price object is required; amount and quantity are sent on the Session. Use a test key until a shop has paid. Webhook endpoint stays `https://<project-ref>.supabase.co/functions/v1/stripe-webhook` for `checkout.session.completed`.
8. **Pilot check.** Create a charity, invite a second email, sign up as that volunteer, price two items, print a ticket, download the CSV, and confirm the online figure stays blank until the marketplace keys return data.

The free pilot works for one shop as soon as steps 1–3 are done. Identification and online estimates wait on step 4 and 5. Taking £29 waits on steps 5 and 7, and on the migration, because the seat columns have to exist first.
