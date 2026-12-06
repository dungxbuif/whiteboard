CREATE TABLE library_catalog_provenance (
 workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE RESTRICT,
 library_item_id uuid NOT NULL,
 revision bigint NOT NULL,
 catalog_id text NOT NULL,
 native_item_id text NOT NULL,
 source_path text NOT NULL,
 source_revision text NOT NULL CHECK (source_revision ~ '^[a-f0-9]{40}$'),
 source_sha256 text NOT NULL CHECK (source_sha256 ~ '^[a-f0-9]{64}$'),
 output_sha256 text NOT NULL CHECK (output_sha256 ~ '^[a-f0-9]{64}$'),
 adapter_version integer NOT NULL CHECK (adapter_version > 0),
 license text NOT NULL,
 author text NOT NULL,
 principal_kind text NOT NULL CHECK (principal_kind IN ('user','agent')),
 principal_id text NOT NULL CHECK (length(principal_id) > 0),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY (library_item_id,revision),
 FOREIGN KEY (library_item_id,revision) REFERENCES library_revisions(library_item_id,revision) ON DELETE RESTRICT,
 FOREIGN KEY (workspace_id,library_item_id) REFERENCES library_items(workspace_id,id) ON DELETE RESTRICT
);
CREATE TABLE library_catalog_receipts (
 workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE RESTRICT,
 request_id uuid NOT NULL,
 principal_kind text NOT NULL CHECK (principal_kind IN ('user','agent')),
 principal_id text NOT NULL CHECK (length(principal_id) > 0),
 payload_hash text NOT NULL CHECK (payload_hash ~ '^[a-f0-9]{64}$'),
 response_body bytea NOT NULL,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY (workspace_id,request_id)
);
CREATE TABLE library_catalog_audit (
 workspace_id uuid NOT NULL,
 request_id uuid NOT NULL,
 library_item_id uuid NOT NULL,
 revision bigint NOT NULL,
 principal_kind text NOT NULL CHECK (principal_kind IN ('user','agent')),
 principal_id text NOT NULL CHECK (length(principal_id) > 0),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY (workspace_id,request_id),
 FOREIGN KEY (workspace_id,request_id) REFERENCES library_catalog_receipts(workspace_id,request_id) ON DELETE RESTRICT,
 FOREIGN KEY (library_item_id,revision) REFERENCES library_catalog_provenance(library_item_id,revision) ON DELETE RESTRICT
);
CREATE TRIGGER library_catalog_provenance_immutable BEFORE UPDATE ON library_catalog_provenance
 FOR EACH ROW EXECUTE FUNCTION reject_library_revision_update();
CREATE TRIGGER library_catalog_receipts_immutable BEFORE UPDATE ON library_catalog_receipts
 FOR EACH ROW EXECUTE FUNCTION reject_library_revision_update();
CREATE TRIGGER library_catalog_audit_immutable BEFORE UPDATE ON library_catalog_audit
 FOR EACH ROW EXECUTE FUNCTION reject_library_revision_update();
