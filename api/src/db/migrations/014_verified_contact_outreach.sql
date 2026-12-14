-- Phase 15: verified public contact details and per-message follow-up content.
ALTER TABLE companies
  ADD COLUMN IF NOT EXISTS public_contact_email_verified BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS public_contact_email_verified_at TIMESTAMPTZ;
ALTER TABLE outreach_messages
  ADD COLUMN IF NOT EXISTS body TEXT;
CREATE INDEX IF NOT EXISTS idx_companies_verified_contact
  ON companies(id) WHERE public_contact_email_verified = true;
ALTER TABLE outreach_messages
  ADD COLUMN IF NOT EXISTS follow_up_step_index INT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_outreach_message_follow_up_step
  ON outreach_messages(outreach_id, follow_up_step_index)
  WHERE follow_up_step_index IS NOT NULL;
