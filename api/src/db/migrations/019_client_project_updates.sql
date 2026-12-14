-- Phase 19: durable project communication and change history.
CREATE TABLE IF NOT EXISTS client_project_updates (
  id BIGSERIAL PRIMARY KEY,
  project_id BIGINT NOT NULL REFERENCES client_projects(id) ON DELETE CASCADE,
  update_type TEXT NOT NULL DEFAULT 'note' CHECK (update_type IN ('note','status','milestone','handover')),
  visibility TEXT NOT NULL DEFAULT 'internal' CHECK (visibility IN ('internal','client')),
  message TEXT NOT NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_by TEXT NOT NULL DEFAULT 'system',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_project_updates_timeline
  ON client_project_updates(project_id,created_at DESC);
