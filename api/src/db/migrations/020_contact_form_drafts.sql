-- Phase 20: prepare, but never auto-submit, public contact-form messages.
CREATE TABLE IF NOT EXISTS contact_form_drafts (
  id BIGSERIAL PRIMARY KEY,
  proposal_id INT NOT NULL REFERENCES proposals(id) ON DELETE CASCADE,
  company_id INT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  target_page_url TEXT NOT NULL,
  action_url TEXT NOT NULL,
  method TEXT NOT NULL CHECK (method IN ('GET','POST')),
  same_origin BOOLEAN NOT NULL DEFAULT true,
  form_fields JSONB NOT NULL DEFAULT '[]'::jsonb,
  has_captcha BOOLEAN NOT NULL DEFAULT false,
  has_file_upload BOOLEAN NOT NULL DEFAULT false,
  message_body TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','submitted','dismissed')),
  submitted_at TIMESTAMPTZ,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_contact_form_drafts_proposal
  ON contact_form_drafts(proposal_id,created_at DESC);
