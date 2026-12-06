DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM scene_asset_copy_candidates)
     OR EXISTS (SELECT 1 FROM scene_asset_upload_attempts WHERE active_candidate_id IS NOT NULL OR staging_retired_at IS NOT NULL OR staging_deleted_at IS NOT NULL) THEN
    RAISE EXCEPTION 'scene asset candidate lifecycle data exists; preserve migration 000058 or restore a verified backup';
  END IF;
END $$;
CREATE OR REPLACE FUNCTION reject_ready_asset_attempt_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status = 'ready' AND NEW IS DISTINCT FROM OLD THEN
    RAISE EXCEPTION 'ready asset upload receipt is immutable' USING ERRCODE = '23000';
  END IF;
  RETURN NEW;
END $$;
ALTER TABLE scene_asset_upload_attempts DROP CONSTRAINT scene_asset_staging_deletion_order;
ALTER TABLE scene_asset_upload_attempts DROP COLUMN active_candidate_id, DROP COLUMN staging_retired_at, DROP COLUMN staging_deleted_at;
DROP TRIGGER scene_asset_candidate_published_immutable ON scene_asset_copy_candidates;
DROP FUNCTION reject_published_scene_asset_candidate_mutation();
DROP TABLE scene_asset_copy_candidates;
