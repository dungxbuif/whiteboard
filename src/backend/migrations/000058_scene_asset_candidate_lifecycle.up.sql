CREATE TABLE scene_asset_copy_candidates (
  id UUID PRIMARY KEY,
  attempt_id UUID NOT NULL REFERENCES scene_asset_upload_attempts(id) ON DELETE RESTRICT,
  storage_bucket TEXT NOT NULL,
  storage_key TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'copying' CHECK (state IN ('copying','published','garbage','deleted')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  deleted_at TIMESTAMPTZ,
  UNIQUE (storage_bucket,storage_key),
  CHECK ((state = 'deleted') = (deleted_at IS NOT NULL))
);
CREATE INDEX scene_asset_candidates_attempt_state ON scene_asset_copy_candidates(attempt_id,state);
CREATE INDEX scene_asset_candidates_cleanup ON scene_asset_copy_candidates(updated_at) WHERE state IN ('copying','garbage');

ALTER TABLE scene_asset_upload_attempts
  ADD COLUMN active_candidate_id UUID REFERENCES scene_asset_copy_candidates(id) ON DELETE RESTRICT,
  ADD COLUMN staging_retired_at TIMESTAMPTZ,
  ADD COLUMN staging_deleted_at TIMESTAMPTZ,
  ADD CONSTRAINT scene_asset_staging_deletion_order CHECK (staging_deleted_at IS NULL OR staging_retired_at IS NOT NULL);
CREATE INDEX scene_asset_attempt_staging_cleanup ON scene_asset_upload_attempts(grant_expires_at)
  WHERE staging_deleted_at IS NULL;

-- Ready receipts keep immutable promotion identity while cleanup may record
-- retirement of the already-expired staging object.
CREATE OR REPLACE FUNCTION reject_ready_asset_attempt_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status = 'ready' AND
     (to_jsonb(NEW) - 'staging_retired_at' - 'staging_deleted_at') IS DISTINCT FROM
     (to_jsonb(OLD) - 'staging_retired_at' - 'staging_deleted_at') THEN
    RAISE EXCEPTION 'ready asset upload receipt is immutable' USING ERRCODE = '23000';
  END IF;
  RETURN NEW;
END $$;

CREATE FUNCTION reject_published_scene_asset_candidate_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.state = 'published' AND NEW IS DISTINCT FROM OLD THEN
    RAISE EXCEPTION 'published scene asset candidate is immutable' USING ERRCODE = '23000';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER scene_asset_candidate_published_immutable BEFORE UPDATE ON scene_asset_copy_candidates
FOR EACH ROW EXECUTE FUNCTION reject_published_scene_asset_candidate_mutation();
