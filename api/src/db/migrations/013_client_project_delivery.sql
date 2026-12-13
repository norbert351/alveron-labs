-- Phase 14: accepted proposals become tracked client delivery projects.
ALTER TABLE service_catalog ADD COLUMN IF NOT EXISTS capabilities JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE service_catalog ADD COLUMN IF NOT EXISTS deliverables JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE service_catalog ADD COLUMN IF NOT EXISTS typical_delivery_days INT;
ALTER TABLE service_catalog ADD COLUMN IF NOT EXISTS pricing_guidance TEXT;
ALTER TABLE service_catalog ADD COLUMN IF NOT EXISTS technical_requirements JSONB NOT NULL DEFAULT '[]'::jsonb;

CREATE TABLE IF NOT EXISTS client_projects (
  id BIGSERIAL PRIMARY KEY,
  proposal_id INT NOT NULL UNIQUE REFERENCES proposals(id) ON DELETE RESTRICT,
  company_id INT NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
  name TEXT NOT NULL,
  service_code TEXT,
  scope TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'kickoff'
    CHECK (status IN ('kickoff','planning','in_progress','client_review','completed','on_hold','cancelled')),
  start_date DATE,
  target_date DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_client_projects_company ON client_projects(company_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_client_projects_status ON client_projects(status, target_date);

CREATE TABLE IF NOT EXISTS client_project_milestones (
  id BIGSERIAL PRIMARY KEY,
  project_id BIGINT NOT NULL REFERENCES client_projects(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  sort_order INT NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','in_progress','blocked','completed','skipped')),
  due_date DATE,
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (project_id, sort_order)
);
CREATE INDEX IF NOT EXISTS idx_project_milestones_project ON client_project_milestones(project_id, sort_order);
