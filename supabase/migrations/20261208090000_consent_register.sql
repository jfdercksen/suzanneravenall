-- =============================================================================
-- Migration: 20261208090000_consent_register
-- Description: the POPIA Consent Register (Johan to Suzanne and Shayna, 8 Dec
--              2026; go-live gate G10). Two tables:
--                * consent_withdrawals: a withdrawal of consent or a marketing
--                  opt-out that reached the team another way (mail, phone,
--                  WhatsApp), logged by staff on /staff/consent with the date
--                  received and the date actioned (their procedure: within 5
--                  working days). Rows are never deleted or rewritten; only
--                  the actioned date (and who actioned it) may be added later,
--                  once.
--                * consent_register_downloads: one row per staff download of
--                  the register spreadsheet, written before the file is sent.
--                  Append-only.
--              Unsubscribe-link clicks are already recorded in
--              public.email_unsubscribes and are read from there.
-- Created: 2026-12-08
-- Apply on: the self-hosted Supabase on aimate-db1 (Johan), BEFORE the web
--           deploy that reads these tables. Ends with NOTIFY pgrst.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- UP
-- ---------------------------------------------------------------------------

CREATE EXTENSION IF NOT EXISTS moddatetime SCHEMA extensions;

CREATE TABLE IF NOT EXISTS public.consent_withdrawals (
  id                 UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  email              TEXT NOT NULL CHECK (email = lower(email) AND email <> ''),
  client_name        TEXT CHECK (client_name IS NULL OR length(client_name) <= 200),
  -- withdrawal = consent to process withdrawn; marketing_opt_out = no more marketing.
  kind               TEXT NOT NULL CHECK (kind IN ('withdrawal', 'marketing_opt_out')),
  -- The marketing channels an opt-out covers (a withdrawal covers everything: empty).
  channels           TEXT[] NOT NULL DEFAULT '{}'
                     CHECK (channels <@ ARRAY['email', 'whatsapp', 'sms']::TEXT[]),
  received_at        TIMESTAMPTZ NOT NULL,
  received_via       TEXT NOT NULL
                     CHECK (received_via IN ('email', 'phone', 'whatsapp', 'sms', 'in_person', 'post', 'other')),
  notes              TEXT CHECK (notes IS NULL OR length(notes) <= 2000),
  actioned_at        TIMESTAMPTZ,
  actioned_by_email  TEXT,
  -- The Payload CMS staff user who logged it.
  logged_by_id       TEXT NOT NULL CHECK (logged_by_id <> ''),
  logged_by_email    TEXT NOT NULL CHECK (logged_by_email <> ''),
  created_at         TIMESTAMPTZ DEFAULT now() NOT NULL,
  updated_at         TIMESTAMPTZ DEFAULT now() NOT NULL
);

CREATE INDEX IF NOT EXISTS consent_withdrawals_email_idx ON public.consent_withdrawals (email);
CREATE INDEX IF NOT EXISTS consent_withdrawals_received_idx ON public.consent_withdrawals (received_at DESC);

COMMENT ON TABLE public.consent_withdrawals IS
  'POPIA Consent Register: withdrawals and marketing opt-outs logged by staff on /staff/consent. Never deleted; only actioned_at / actioned_by_email may be set, once. Service-role only. Never add policies for anon/authenticated.';

ALTER TABLE public.consent_withdrawals ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.consent_withdrawals FROM anon, authenticated;

DROP TRIGGER IF EXISTS consent_withdrawals_updated_at ON public.consent_withdrawals;
CREATE TRIGGER consent_withdrawals_updated_at
  BEFORE UPDATE ON public.consent_withdrawals
  FOR EACH ROW EXECUTE FUNCTION extensions.moddatetime (updated_at);

-- Only the actioned fields may change, only from empty to set; no deletes.
CREATE OR REPLACE FUNCTION public.consent_withdrawals_guard()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP <> 'UPDATE' THEN
    RAISE EXCEPTION 'consent_withdrawals rows are never deleted';
  END IF;
  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.email IS DISTINCT FROM OLD.email
     OR NEW.client_name IS DISTINCT FROM OLD.client_name
     OR NEW.kind IS DISTINCT FROM OLD.kind
     OR NEW.channels IS DISTINCT FROM OLD.channels
     OR NEW.received_at IS DISTINCT FROM OLD.received_at
     OR NEW.received_via IS DISTINCT FROM OLD.received_via
     OR NEW.notes IS DISTINCT FROM OLD.notes
     OR NEW.logged_by_id IS DISTINCT FROM OLD.logged_by_id
     OR NEW.logged_by_email IS DISTINCT FROM OLD.logged_by_email
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'consent_withdrawals: only the actioned date may be added';
  END IF;
  IF OLD.actioned_at IS NOT NULL THEN
    RAISE EXCEPTION 'consent_withdrawals: the actioned date is already set';
  END IF;
  IF NEW.actioned_at IS NULL OR NEW.actioned_by_email IS NULL OR NEW.actioned_by_email = '' THEN
    RAISE EXCEPTION 'consent_withdrawals: the actioned date and who actioned it are set together';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS consent_withdrawals_guard ON public.consent_withdrawals;
CREATE TRIGGER consent_withdrawals_guard
  BEFORE UPDATE OR DELETE ON public.consent_withdrawals
  FOR EACH ROW EXECUTE FUNCTION public.consent_withdrawals_guard();

DROP TRIGGER IF EXISTS consent_withdrawals_no_truncate ON public.consent_withdrawals;
CREATE TRIGGER consent_withdrawals_no_truncate
  BEFORE TRUNCATE ON public.consent_withdrawals
  FOR EACH STATEMENT EXECUTE FUNCTION public.consent_withdrawals_guard();

CREATE TABLE IF NOT EXISTS public.consent_register_downloads (
  id            UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  viewer_id     TEXT NOT NULL CHECK (viewer_id <> ''),
  viewer_email  TEXT NOT NULL CHECK (viewer_email <> ''),
  viewer_role   TEXT NOT NULL CHECK (viewer_role <> ''),
  -- The search the download was filtered by ('' = the whole register) and its row count.
  search        TEXT NOT NULL DEFAULT '',
  row_count     INTEGER NOT NULL CHECK (row_count >= 0),
  downloaded_at TIMESTAMPTZ DEFAULT now() NOT NULL,
  created_at    TIMESTAMPTZ DEFAULT now() NOT NULL,
  updated_at    TIMESTAMPTZ DEFAULT now() NOT NULL
);

CREATE INDEX IF NOT EXISTS consent_register_downloads_viewer_idx
  ON public.consent_register_downloads (viewer_email, downloaded_at DESC);

COMMENT ON TABLE public.consent_register_downloads IS
  'Access log (POPIA): one row per staff download of the Consent Register spreadsheet, written before the file is sent. Append-only. Service-role only.';

ALTER TABLE public.consent_register_downloads ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.consent_register_downloads FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.consent_register_downloads_append_only()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'consent_register_downloads is append-only';
END;
$$;

DROP TRIGGER IF EXISTS consent_register_downloads_append_only ON public.consent_register_downloads;
CREATE TRIGGER consent_register_downloads_append_only
  BEFORE UPDATE OR DELETE ON public.consent_register_downloads
  FOR EACH ROW EXECUTE FUNCTION public.consent_register_downloads_append_only();

DROP TRIGGER IF EXISTS consent_register_downloads_no_truncate ON public.consent_register_downloads;
CREATE TRIGGER consent_register_downloads_no_truncate
  BEFORE TRUNCATE ON public.consent_register_downloads
  FOR EACH STATEMENT EXECUTE FUNCTION public.consent_register_downloads_append_only();

NOTIFY pgrst, 'reload schema';

-- ---------------------------------------------------------------------------
-- DOWN (only before any real withdrawal is logged: these are POPIA records)
-- ---------------------------------------------------------------------------
-- DROP TRIGGER IF EXISTS consent_register_downloads_no_truncate ON public.consent_register_downloads;
-- DROP TRIGGER IF EXISTS consent_register_downloads_append_only ON public.consent_register_downloads;
-- DROP FUNCTION IF EXISTS public.consent_register_downloads_append_only();
-- DROP TABLE IF EXISTS public.consent_register_downloads;
-- DROP TRIGGER IF EXISTS consent_withdrawals_no_truncate ON public.consent_withdrawals;
-- DROP TRIGGER IF EXISTS consent_withdrawals_guard ON public.consent_withdrawals;
-- DROP TRIGGER IF EXISTS consent_withdrawals_updated_at ON public.consent_withdrawals;
-- DROP FUNCTION IF EXISTS public.consent_withdrawals_guard();
-- DROP TABLE IF EXISTS public.consent_withdrawals;
-- NOTIFY pgrst, 'reload schema';
