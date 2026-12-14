-- Phase 18: store public contact candidates separately from verified recipients.
CREATE TABLE IF NOT EXISTS company_contact_candidates (
  id BIGSERIAL PRIMARY KEY,
  company_id INT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  source_url TEXT NOT NULL,
  evidence TEXT NOT NULL,
  confidence NUMERIC(4,3) NOT NULL DEFAULT 0.75 CHECK (confidence >= 0 AND confidence <= 1),
  extraction_method TEXT NOT NULL DEFAULT 'public_website',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','verified','rejected')),
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (company_id,email,source_url)
);
CREATE INDEX IF NOT EXISTS idx_contact_candidates_review
  ON company_contact_candidates(company_id,status,confidence DESC,created_at DESC);
