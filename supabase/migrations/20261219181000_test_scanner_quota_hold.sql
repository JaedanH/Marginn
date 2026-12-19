-- Test Scanner 1 counts a scan before the history row is written.
-- Classic analyse-item still decrements drop-in tokens on scans insert.
-- A hold lets the later insert skip that second drop-in decrement.

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS scan_quota_holds integer NOT NULL DEFAULT 0;

CREATE OR REPLACE FUNCTION public.consume_scan_quota(p_user_id uuid)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  user_profile profiles%ROWTYPE;
BEGIN
  SELECT * INTO user_profile
  FROM profiles
  WHERE id = p_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN 'Scan limit reached';
  END IF;

  IF user_profile.plan IN ('trader', 'pro') THEN
    RETURN 'ok';
  END IF;

  IF user_profile.plan IN ('drop_in', 'drop-in') THEN
    IF COALESCE(user_profile.token_balance, 0) < 1 THEN
      RETURN 'Insufficient token balance';
    END IF;
    UPDATE profiles
    SET token_balance = token_balance - 1,
        scan_quota_holds = scan_quota_holds + 1
    WHERE id = p_user_id;
    RETURN 'ok';
  END IF;

  IF COALESCE(user_profile.scans_limit, 0) <= 0 THEN
    RETURN 'Scan limit reached';
  END IF;

  UPDATE profiles
  SET scans_limit = scans_limit - 1,
      scans_used_this_month = COALESCE(scans_used_this_month, 0) + 1,
      scan_quota_holds = scan_quota_holds + 1
  WHERE id = p_user_id;
  RETURN 'ok';
END;
$$;

CREATE OR REPLACE FUNCTION public.refund_scan_quota(p_user_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  user_profile profiles%ROWTYPE;
BEGIN
  SELECT * INTO user_profile
  FROM profiles
  WHERE id = p_user_id
  FOR UPDATE;

  IF NOT FOUND OR COALESCE(user_profile.scan_quota_holds, 0) <= 0 THEN
    RETURN;
  END IF;

  IF user_profile.plan IN ('drop_in', 'drop-in') THEN
    UPDATE profiles
    SET token_balance = COALESCE(token_balance, 0) + 1,
        scan_quota_holds = scan_quota_holds - 1
    WHERE id = p_user_id;
    RETURN;
  END IF;

  IF user_profile.plan IN ('trader', 'pro') THEN
    UPDATE profiles
    SET scan_quota_holds = GREATEST(scan_quota_holds - 1, 0)
    WHERE id = p_user_id;
    RETURN;
  END IF;

  UPDATE profiles
  SET scans_limit = COALESCE(scans_limit, 0) + 1,
      scans_used_this_month = GREATEST(COALESCE(scans_used_this_month, 0) - 1, 0),
      scan_quota_holds = scan_quota_holds - 1
  WHERE id = p_user_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.check_scan_limit()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $function$
DECLARE
  user_profile profiles%ROWTYPE;
BEGIN
  SELECT * INTO user_profile
  FROM profiles
  WHERE id = NEW.user_id
  FOR UPDATE;

  IF user_profile.plan IN ('trader', 'pro') THEN
    IF COALESCE(user_profile.scan_quota_holds, 0) > 0 THEN
      UPDATE profiles
      SET scan_quota_holds = scan_quota_holds - 1
      WHERE id = NEW.user_id;
    END IF;
    RETURN NEW;
  END IF;

  IF user_profile.plan IN ('drop_in', 'drop-in') THEN
    IF COALESCE(user_profile.scan_quota_holds, 0) > 0 THEN
      UPDATE profiles
      SET scan_quota_holds = scan_quota_holds - 1
      WHERE id = NEW.user_id;
      RETURN NEW;
    END IF;
    IF COALESCE(user_profile.token_balance, 0) < 1 THEN
      RAISE EXCEPTION 'Insufficient token balance';
    END IF;
    UPDATE profiles
    SET token_balance = token_balance - 1
    WHERE id = NEW.user_id;
    RETURN NEW;
  END IF;

  IF COALESCE(user_profile.scan_quota_holds, 0) > 0 THEN
    UPDATE profiles
    SET scan_quota_holds = scan_quota_holds - 1
    WHERE id = NEW.user_id;
    RETURN NEW;
  END IF;

  IF COALESCE(user_profile.scans_limit, 0) <= 0 THEN
    RAISE EXCEPTION 'Scan limit reached';
  END IF;

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.consume_scan_quota(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.consume_scan_quota(uuid) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_scan_quota(uuid) TO service_role;

REVOKE ALL ON FUNCTION public.refund_scan_quota(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.refund_scan_quota(uuid) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.refund_scan_quota(uuid) TO service_role;
