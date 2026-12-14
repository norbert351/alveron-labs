-- Phase 22: source freshness checks without treating access failures as expiry.
ALTER TABLE opportunity_records
  ADD COLUMN IF NOT EXISTS source_checked_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS source_http_status INT,
  ADD COLUMN IF NOT EXISTS source_check_error TEXT,
  ADD COLUMN IF NOT EXISTS expiry_reason TEXT;
CREATE INDEX IF NOT EXISTS idx_opportunity_records_source_stale
  ON opportunity_records(source_checked_at,deadline_at)
  WHERE status NOT IN ('closed','expired','rejected','applied');
