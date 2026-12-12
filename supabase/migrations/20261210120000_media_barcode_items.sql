-- Optional columns and check updates for barcode / ISBN shop-floor items.
-- Do not apply this against a live database from the app. The floor saves with the
-- existing charity_priced_items columns when these constraints or columns are absent:
-- identification_source falls back to staff, seed prices are stored only in the
-- on-device practice bag, and the barcode is kept in size_label.

alter table public.charity_priced_items
  add column if not exists barcode text,
  add column if not exists media_format text;

comment on column public.charity_priced_items.barcode is
  'ISBN or barcode captured on the shop floor. Also copied into size_label so older databases still keep the number.';

comment on column public.charity_priced_items.media_format is
  'Display format from a public catalogue, such as Paperback, Vinyl, or CD.';

alter table public.charity_priced_items
  drop constraint if exists charity_priced_items_identification_source_check;

alter table public.charity_priced_items
  add constraint charity_priced_items_identification_source_check
  check (identification_source in ('analyse-item', 'staff', 'unavailable', 'barcode'));

alter table public.charity_priced_items
  drop constraint if exists charity_priced_items_online_source_check;

alter table public.charity_priced_items
  add constraint charity_priced_items_online_source_check
  check (online_value_source in ('live', 'unavailable', 'estimate'));

alter table public.charity_priced_items
  drop constraint if exists charity_priced_items_live_value_check;

alter table public.charity_priced_items
  add constraint charity_priced_items_live_value_check
  check (
    (online_value_source = 'live' and online_value_gbp is not null)
    or (online_value_source = 'estimate' and online_value_gbp is not null)
    or (online_value_source = 'unavailable' and online_value_gbp is null)
  );

alter table public.charity_priced_items
  drop constraint if exists charity_priced_items_online_reason_check;

alter table public.charity_priced_items
  add constraint charity_priced_items_online_reason_check
  check (online_reason is null or online_reason in ('live_value', 'brand_check', 'format_signal'));

comment on column public.charity_priced_items.online_value_source is
  'live = eBay Browse asking prices. estimate = UK shop-floor seed, not a sold listing. unavailable = no figure stored.';
