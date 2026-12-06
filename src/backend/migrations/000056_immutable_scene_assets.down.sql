DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM scene_assets WHERE object_state <> 'legacy')
     OR EXISTS (SELECT 1 FROM scene_asset_upload_attempts) THEN
    RAISE EXCEPTION 'immutable asset data exists; roll forward or restore a verified backup';
  END IF;
END $$;
DROP TRIGGER scene_assets_ready_immutable ON scene_assets;
DROP FUNCTION reject_ready_scene_asset_mutation();
DROP TRIGGER scene_asset_attempts_ready_immutable ON scene_asset_upload_attempts;
DROP FUNCTION reject_ready_asset_attempt_mutation();
DROP TABLE scene_asset_upload_attempts;
ALTER TABLE scene_assets
  DROP CONSTRAINT scene_assets_ready_verification_check,
  DROP COLUMN verified_at,
  DROP COLUMN object_sha256,
  DROP COLUMN object_state;
