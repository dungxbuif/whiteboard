ALTER TABLE scene_assets
  ADD COLUMN object_state TEXT NOT NULL DEFAULT 'legacy'
    CONSTRAINT scene_assets_object_state_check CHECK (object_state IN ('legacy', 'staging', 'ready', 'repair')),
  ADD COLUMN object_sha256 TEXT
    CONSTRAINT scene_assets_object_sha256_check CHECK (object_sha256 IS NULL OR object_sha256 ~ '^[a-f0-9]{64}$'),
  ADD COLUMN verified_at TIMESTAMPTZ,
  ADD CONSTRAINT scene_assets_ready_verification_check CHECK (
    object_state <> 'ready' OR (object_sha256 IS NOT NULL AND verified_at IS NOT NULL AND byte_size > 0)
  );

CREATE TABLE scene_asset_upload_attempts (
  id UUID PRIMARY KEY,
  workspace_id UUID NOT NULL,
  scene_id UUID NOT NULL,
  asset_id UUID NOT NULL,
  file_id TEXT NOT NULL CHECK (char_length(file_id) BETWEEN 1 AND 128),
  principal_type TEXT NOT NULL CHECK (principal_type IN ('user', 'public')),
  principal_id TEXT NOT NULL CHECK (char_length(principal_id) BETWEEN 1 AND 256),
  staging_bucket TEXT NOT NULL,
  staging_key TEXT NOT NULL,
  expected_mime_type TEXT NOT NULL CHECK (expected_mime_type IN ('image/png', 'image/jpeg', 'image/gif', 'image/webp')),
  expected_byte_size BIGINT NOT NULL CHECK (expected_byte_size BETWEEN 1 AND 10485760),
  expected_sha256 TEXT CHECK (expected_sha256 IS NULL OR expected_sha256 ~ '^[a-f0-9]{64}$'),
  grant_expires_at TIMESTAMPTZ NOT NULL,
  status TEXT NOT NULL DEFAULT 'staging' CHECK (status IN ('staging', 'repair', 'ready')),
  object_sha256 TEXT CHECK (object_sha256 IS NULL OR object_sha256 ~ '^[a-f0-9]{64}$'),
  verified_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  FOREIGN KEY (workspace_id, scene_id, asset_id) REFERENCES scene_assets(workspace_id, scene_id, id) ON DELETE RESTRICT,
  CONSTRAINT scene_asset_attempt_ready_check CHECK (status <> 'ready' OR (object_sha256 IS NOT NULL AND verified_at IS NOT NULL))
);
CREATE UNIQUE INDEX scene_asset_attempt_staging_key ON scene_asset_upload_attempts(staging_bucket, staging_key);
CREATE INDEX scene_asset_attempt_asset_status ON scene_asset_upload_attempts(asset_id, status);
CREATE INDEX scene_asset_attempt_expiry ON scene_asset_upload_attempts(grant_expires_at) WHERE status <> 'ready';

CREATE FUNCTION reject_ready_scene_asset_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.object_state = 'ready' AND (
    NEW.object_state IS DISTINCT FROM OLD.object_state OR
    NEW.storage_bucket IS DISTINCT FROM OLD.storage_bucket OR
    NEW.storage_key IS DISTINCT FROM OLD.storage_key OR
    NEW.object_sha256 IS DISTINCT FROM OLD.object_sha256 OR
    NEW.verified_at IS DISTINCT FROM OLD.verified_at OR
    NEW.byte_size IS DISTINCT FROM OLD.byte_size OR
    NEW.mime_type IS DISTINCT FROM OLD.mime_type OR
    NEW.sha256 IS DISTINCT FROM OLD.sha256 OR
    NEW.width IS DISTINCT FROM OLD.width OR
    NEW.height IS DISTINCT FROM OLD.height OR
    NEW.workspace_id IS DISTINCT FROM OLD.workspace_id OR
    NEW.scene_id IS DISTINCT FROM OLD.scene_id OR
    NEW.file_id IS DISTINCT FROM OLD.file_id OR
    NEW.asset_kind IS DISTINCT FROM OLD.asset_kind
  ) THEN
    RAISE EXCEPTION 'ready scene asset object identity is immutable' USING ERRCODE = '23000';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER scene_assets_ready_immutable BEFORE UPDATE ON scene_assets
FOR EACH ROW EXECUTE FUNCTION reject_ready_scene_asset_mutation();

CREATE FUNCTION reject_ready_asset_attempt_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status = 'ready' AND NEW IS DISTINCT FROM OLD THEN
    RAISE EXCEPTION 'ready asset upload receipt is immutable' USING ERRCODE = '23000';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER scene_asset_attempts_ready_immutable BEFORE UPDATE ON scene_asset_upload_attempts
FOR EACH ROW EXECUTE FUNCTION reject_ready_asset_attempt_mutation();
