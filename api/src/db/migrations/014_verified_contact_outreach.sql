-- Phase 15: verified public contact details and per-message follow-up content.
ALTER TABLE companies
  ADD COLUMN IF NOT EXISTS public_contact_email_verified BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS public_contact_email_verified_at TIMESTAMPTZ;
ALTER TABLE outreach_messages
  ADD COLUMN IF NOT EXISTS body TEXT;
CREATE INDEX IF NOT EXISTS idx_companies_verified_contact
  ON companies(id) WHERE public_contact_email_verified = true;
