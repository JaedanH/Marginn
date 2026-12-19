-- Smoke-test account, referral, brand, and listing-photo access.
-- Idempotent. Not applied to the live project by this change.
-- Apply this file yourself in Supabase after the earlier Marginn migrations.

-- ── profiles: live currently has RLS on and no policies, so signed-in reads
--    and the sign-up upsert return 403. Restore own-row access. ──────────────
DO $$
BEGIN
  IF to_regclass('public.profiles') IS NULL THEN
    RAISE NOTICE 'smoke_test_account: skip profiles — table missing';
    RETURN;
  END IF;

  ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

  DROP POLICY IF EXISTS profiles_select_own ON public.profiles;
  CREATE POLICY profiles_select_own
    ON public.profiles
    FOR SELECT
    TO authenticated
    USING (id = (select auth.uid()));

  DROP POLICY IF EXISTS profiles_insert_own ON public.profiles;
  CREATE POLICY profiles_insert_own
    ON public.profiles
    FOR INSERT
    TO authenticated
    WITH CHECK (id = (select auth.uid()));

  DROP POLICY IF EXISTS profiles_update_own ON public.profiles;
  CREATE POLICY profiles_update_own
    ON public.profiles
    FOR UPDATE
    TO authenticated
    USING (id = (select auth.uid()))
    WITH CHECK (id = (select auth.uid()));

  GRANT SELECT, INSERT, UPDATE ON TABLE public.profiles TO authenticated;
  GRANT ALL ON TABLE public.profiles TO service_role;
END $$;

-- Free-plan rows created with the live default of 0 scans should match the
-- five-scan free allowance used at sign-up.
UPDATE public.profiles
SET scans_limit = 5
WHERE coalesce(plan, 'free') = 'free'
  AND coalesce(scans_limit, 0) = 0
  AND coalesce(scans_used_this_month, 0) = 0;

-- ── brands: catalogue is public read. Keep anon and authenticated SELECT. ───
DO $$
BEGIN
  IF to_regclass('public.brands') IS NULL THEN
    RAISE NOTICE 'smoke_test_account: skip brands — table missing';
    RETURN;
  END IF;

  ALTER TABLE public.brands ENABLE ROW LEVEL SECURITY;

  DROP POLICY IF EXISTS brands_select_anon ON public.brands;
  CREATE POLICY brands_select_anon
    ON public.brands
    FOR SELECT
    TO anon
    USING (true);

  DROP POLICY IF EXISTS brands_select_authenticated ON public.brands;
  CREATE POLICY brands_select_authenticated
    ON public.brands
    FOR SELECT
    TO authenticated
    USING (true);

  GRANT SELECT ON TABLE public.brands TO anon, authenticated;
  GRANT ALL ON TABLE public.brands TO service_role;
END $$;

-- ── referrals: the app ordered by created_at, which live does not have.
--    Keep date_referred and add created_at as the same instant. ─────────────
DO $$
BEGIN
  IF to_regclass('public.referrals') IS NULL THEN
    RAISE NOTICE 'smoke_test_account: skip referrals — table missing';
    RETURN;
  END IF;

  ALTER TABLE public.referrals
    ADD COLUMN IF NOT EXISTS created_at timestamptz DEFAULT now();

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'referrals' AND column_name = 'date_referred'
  ) THEN
    UPDATE public.referrals
    SET created_at = coalesce(created_at, date_referred, now())
    WHERE created_at IS NULL;
  ELSE
    UPDATE public.referrals
    SET created_at = now()
    WHERE created_at IS NULL;
  END IF;

  ALTER TABLE public.referrals
    ALTER COLUMN created_at SET DEFAULT now();
END $$;

-- ── listing photos: QC drafts need a stored image the shop can read. ────────
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'listing-photos',
  'listing-photos',
  false,
  10485760,
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif']
)
ON CONFLICT (id) DO UPDATE SET
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

DROP POLICY IF EXISTS listing_photos_select_own ON storage.objects;
CREATE POLICY listing_photos_select_own
  ON storage.objects
  FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'listing-photos'
    AND (storage.foldername(name))[1] = (select auth.uid())::text
  );

DROP POLICY IF EXISTS listing_photos_insert_own ON storage.objects;
CREATE POLICY listing_photos_insert_own
  ON storage.objects
  FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'listing-photos'
    AND (storage.foldername(name))[1] = (select auth.uid())::text
  );

DROP POLICY IF EXISTS listing_photos_update_own ON storage.objects;
CREATE POLICY listing_photos_update_own
  ON storage.objects
  FOR UPDATE
  TO authenticated
  USING (
    bucket_id = 'listing-photos'
    AND (storage.foldername(name))[1] = (select auth.uid())::text
  )
  WITH CHECK (
    bucket_id = 'listing-photos'
    AND (storage.foldername(name))[1] = (select auth.uid())::text
  );
