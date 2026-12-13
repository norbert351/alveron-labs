-- Phase 13: businesses whose public discovery records do not include a website.
-- Keep website absence explicitly unverified until a human confirms it.
ALTER TABLE companies ALTER COLUMN website DROP NOT NULL;
ALTER TABLE companies ADD COLUMN IF NOT EXISTS website_status TEXT NOT NULL DEFAULT 'unknown'
  CHECK (website_status IN ('unknown','found','not_listed','not_found','verified_absent'));
ALTER TABLE companies ADD COLUMN IF NOT EXISTS website_checked_at TIMESTAMPTZ;
ALTER TABLE companies ADD COLUMN IF NOT EXISTS public_profiles JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE companies ADD COLUMN IF NOT EXISTS public_contact_email TEXT;
ALTER TABLE companies ADD COLUMN IF NOT EXISTS public_contact_phone TEXT;
ALTER TABLE companies ADD COLUMN IF NOT EXISTS decision_maker_name TEXT;
ALTER TABLE companies ADD COLUMN IF NOT EXISTS decision_maker_role TEXT;
ALTER TABLE companies ADD COLUMN IF NOT EXISTS contact_evidence JSONB NOT NULL DEFAULT '[]'::jsonb;

UPDATE companies SET website_status = CASE
  WHEN website IS NOT NULL AND btrim(website) <> '' THEN 'found'
  ELSE 'unknown'
END
WHERE website_status = 'unknown';

CREATE INDEX IF NOT EXISTS idx_companies_website_status
  ON companies(website_status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_companies_no_website_queue
  ON companies(created_at DESC)
  WHERE website IS NULL OR website_status IN ('not_listed','not_found','verified_absent');
