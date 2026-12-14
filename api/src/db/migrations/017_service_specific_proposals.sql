-- Phase 17: proposals carry a scoped, service-specific statement of work.
ALTER TABLE proposals ADD COLUMN IF NOT EXISTS proposal_type TEXT NOT NULL DEFAULT 'general';
ALTER TABLE proposals ADD COLUMN IF NOT EXISTS service_code TEXT REFERENCES service_catalog(code) ON DELETE SET NULL;
ALTER TABLE proposals ADD COLUMN IF NOT EXISTS scope_summary TEXT NOT NULL DEFAULT '';
ALTER TABLE proposals ADD COLUMN IF NOT EXISTS deliverables JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE proposals ADD COLUMN IF NOT EXISTS assumptions JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE proposals ADD COLUMN IF NOT EXISTS exclusions JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE proposals ADD COLUMN IF NOT EXISTS pricing_guidance TEXT;
ALTER TABLE proposals ADD COLUMN IF NOT EXISTS timeline_guidance TEXT;
CREATE INDEX IF NOT EXISTS idx_proposals_service_code ON proposals(service_code);
