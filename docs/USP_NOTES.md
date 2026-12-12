# USP notes

How Marginn differs from charity listing tools, and what is actually in this branch. Prices that are not set are not charged. Nothing here was applied to the live database.

## How Marginn differs

Thriftify 1.0 was a whole-shop direct-to-consumer marketplace. It needed paid buyer acquisition because the buyers were not already there. Marginn lists only the high-value pieces a shop chooses, and it syndicates those listings to eBay, where the buyers already are. The shop floor still gets a rail price. The online listing is a separate decision.

Thriftify 2.0, Listing Monster, ListAid, Listopia, and Minimist are back-office tools. Staff pay, then list one item at a time. Marginn is free for the shop. It prices the whole rail at the till, and it connects local resellers to that rail with reserve-and-collect. The online step is the exception, for the flagged item, not the job.

Vinted, Depop, and eBay do not collect from a charity shop floor. Marginn does. A reseller can reserve a piece and pick it up, or buy it and have it posted.

Revenue, when billing is switched on, is Reseller Pro at £3.99 a month plus a commission of 5–8% on a posted sale (default 6%). That commission is a placeholder application fee in this build. It is not collected. Stripe is test mode only. eBay is the sandbox. Shops are not billed.

Competitors in view: ListAid, Minimist, Listing Monster, MicroMkt Vision, Shopfront, Listopia, Thriftify. They charge charities and centre on listing online or pricing on the shop floor. Homevia does reserve-and-collect for charity furniture, not clothing rails.

## Public browse of in-store stock

**What it is.** A public page of what is on charity rails today, at the ticket price, with the shop and how long ago it was scanned.

**Gap.** The tools above either list on marketplaces or stay inside the shop. None of them is a public browse of in-store clothing stock.

**How it works.** A priced scan can be published when the shop opts in (`public_listing` defaults off). `/browse` shows rail price, identity, shop, town, and age. Online value and the send-online flag are not in the public function. Sold, hidden, and items older than the shop window (default 14 days) drop off. The detail page says the piece is in the shop and may already have sold.

**Revenue.** Publishing is free for the shop.

**Risks.** Someone travels and the item has gone. Cherry-pickers learn which pieces are worth more online. **Mitigation:** mark sold, the 14-day window, and no online figure on the public page.

**Status.** Built for the practice rail in the browser and as SQL (`charity_browse_items`). Not applied to the live project.

## Free for shops, resellers pay

**What it is.** Scanning, rail prices, tickets, and the public rail are free for the charity. Reseller Pro is £3.99 a month for instant alerts, reserve and collect, and more saved searches. Shop Plus is an optional chain tier (multi-shop dashboard, till CSV, insights) with no price set.

**Gap.** ListAid, Listing Monster, Listopia, Minimist, Shopfront, MicroMkt, and Thriftify charge the charity. Marginn’s headline is the other way round.

**How it works.** The pricing page shows £3.99/month and does not open Stripe. `stripe-checkout` has `reseller_pro` at 399 pence and returns an error unless `STRIPE_SECRET_KEY` starts with `sk_test_`. There is no annual price. Shop Plus is still unpriced. The earlier £29 per shop amount is not on the page.

**Revenue.** Reseller Pro at £3.99/month, once billing is switched on in test and then live. Shop Plus later, for chains. Not billed in this build.

**Risks.** The price is read as a charge that already happens. **Mitigation:** the pages say “not billed yet” and “Stripe test mode only”, and there is no checkout button.

**Status.** Price is set in the UI and in checkout config. Billing is not live.

## Reserve and collect

**What it is.** A reseller holds a rail item for a set time (default 24 hours) with a deposit (default a flat £2, per shop). The card shows Reserved. The shop sees the hold and a collection code. On collection the deposit is meant to count towards the price. On a no-show the hold ends. Whether the shop keeps the deposit is a per-shop flag.

**Gap.** Homevia does this for furniture. The clothing tools above do not hold an in-store garment for a named collector.

**How it works.** Practice holds live in this browser and do not charge a card. Signed-in holds are `charity_reserve_item` (migration `20261205190000_reserve_alerts_donors.sql`). `charity_release_expired_reservations` is the expiry job for pg_cron. It is not scheduled here. Stripe deposits go through `stripe-deposit-test`, which refuses any secret that does not start with `sk_test_`. No live charge is possible from that function. Charities receiving the money themselves would need Stripe Connect onboarding, which is not built. The owner would create a Connect platform, onboard each charity, and take the deposit on the connected account. Until then the hold is recorded and `deposit_status` stays `not_charged`.

**Revenue.** The deposit is the shop’s, not Marginn’s fee. Reserve and collect is a Reseller Pro feature at £3.99/month. The gate is not enforced while that subscription is not billed.

**Risks.** A hold with no payment is only a promise. A live Stripe key would charge real cards. **Mitigation:** test keys only, and the UI says when nothing was charged. Expired holds are not shown as active even before the cron runs, because the public query checks `reserved_until`.

**Status.** Practice flow built (reserve button, code, shop list). Database functions and the test-only Stripe function are in the repo and not deployed by this change.

## Instant alerts

**What it is.** A saved search (brand, category, size, max price, town or postcode, and a radius that is stored but not applied). A match would notify the user: instant on Reseller Pro, a daily digest on the free account.

**Gap.** The listing tools notify about online listings or nothing. They do not alert a reseller that a garment has just been priced onto a nearby rail.

**How it works.** Saved searches are account rows. Delivery is `deliverAlert` in `src/charity/alerts.ts`. It returns `not_configured` unless `VITE_RESEND_API_KEY` is set, `unsubscribed` if the search was removed, and `rate_limited` after 20 attempts in an hour. Web push is not registered. Radius in miles is saved and not used, because shops have no coordinates. Unsubscribe is removing the search.

**Revenue.** Instant alerts are included in Reseller Pro at £3.99/month. The digest is free. Neither is sent in this build.

**Risks.** Alerting on a seed match, or emailing without consent. **Mitigation:** nothing is sent without a key, and the copy says so.

**Status.** Saved searches and the provider interface are built. Delivery is a stub until a key exists.

## Donor impact messages

**What it is.** If a donor reference is taken and the donor opts in, a sale can trigger one message: the item, the price, and Gift Aid at 25p per £1 where the flag is on.

**Gap.** Shop-floor pricing tools do not close the loop back to the person who donated the coat.

**How it works.** Opt-in is a separate checkbox from Gift Aid. The shop has its own on/off switch (default off) and a template. A queued preview is stored in the browser and labelled not sent. There is no SMS or email provider in the product. This is not a claim of HMRC retail Gift Aid scheme compliance.

**Revenue.** Included for shops. Not a paid add-on.

**Risks.** Messaging without consent breaks PECR. Gift Aid wording can be read as an HMRC scheme. Donor references are personal data. **Mitigation:** explicit opt-in, shop switch default off, messages not sent, public rail does not include donor fields, and the owner must check HMRC guidance and UK GDPR before turning a provider on.

**Status.** Opt-in checkbox and an unsent preview queue. Provider is a placeholder.

## Local price insights

**What it is.** Per shop: what was priced and what sold, by category. Per area: sell-through and prices only as anonymised aggregates, and only when at least five shops have outcomes. Top brands and under/over-priced calls need sold prices the sample does not have yet.

**Gap.** The other tools report a shop’s own online listings. They do not show an area of charity rails without exposing one charity.

**How it works.** `/shop/insights` shows this browser’s counts and states that the area figure is hidden. `charity_area_insights()` returns only `available: false` and a shop count until five shops have outcome rows. It does not return names, brands, or prices.

**Revenue.** Positioned as Marginn Insights, a Shop Plus add-on. Placeholder. Not billed.

**Risks.** A small area average identifies the only shop that priced Barbour. **Mitigation:** the five-shop floor, and no prices in the cross-charity function.

**Status.** Shop page and the aggregate function are built. The area numbers are a stub by design until the threshold is met.

## High-value marketplace

**What it is.** During a scan, an item is flagged when the online estimate is at least the shop’s threshold (default £25) or when a confirmed brand is on the premium list. The shop edits a draft and lists it on Marginn. The same action calls eBay’s Sell API in the sandbox. A buyer can reserve and collect, or buy and post.

**What is built in the browser.** The flag, the editable draft, the practice listing, the Online / high value filter on `/browse`, reserve with a collection code, buy-and-post recorded on the pick-and-post list, postage and the 5–8% commission field (default 6%).

**What is a placeholder.** eBay publish, withdraw, and Fulfillment polling run only when sandbox secrets are set. Without them the listing stays on Marginn and the screen says the shop is not connected. Stripe Checkout is created only with an `sk_test_` key. The application fee is not collected. Stripe Connect onboarding is a scaffold and does not create accounts. Floor photos are not uploaded with the practice listing. Notification subscriptions are not registered.

**Migration.** `20261209140000_high_value_marketplace.sql`, after the earlier charity migrations. Not applied by this change.

