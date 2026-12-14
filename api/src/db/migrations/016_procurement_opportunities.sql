-- Phase 16: add a distinct procurement opportunity type.
ALTER TABLE opportunity_records
  DROP CONSTRAINT IF EXISTS opportunity_records_opportunity_type_check;
ALTER TABLE opportunity_records
  ADD CONSTRAINT opportunity_records_opportunity_type_check
  CHECK (opportunity_type IN ('remote_job','paid_task','agency_contract','business_lead','paid_research','technical_content','procurement'));

ALTER TABLE opportunity_source_runs
  DROP CONSTRAINT IF EXISTS opportunity_source_runs_opportunity_type_check;
ALTER TABLE opportunity_source_runs
  ADD CONSTRAINT opportunity_source_runs_opportunity_type_check
  CHECK (opportunity_type IN ('remote_job','paid_task','agency_contract','business_lead','paid_research','technical_content','procurement'));
