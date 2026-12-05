CREATE TABLE agent_scene_duplicate_requests (
  workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  key_id UUID NOT NULL REFERENCES agent_keys(id) ON DELETE CASCADE,
  request_id UUID NOT NULL CHECK (request_id <> '00000000-0000-0000-0000-000000000000'::uuid),
  source_scene_id UUID NOT NULL,
  target_scene_id UUID NOT NULL,
  folder_id UUID,
  title TEXT NOT NULL CHECK (char_length(title) BETWEEN 1 AND 200),
  payload_hash TEXT NOT NULL CHECK (payload_hash ~ '^[0-9a-f]{64}$'),
  source_writer_mode TEXT NOT NULL CHECK (source_writer_mode IN ('v1','v2')),
  source_content JSONB CHECK (source_content IS NULL OR (jsonb_typeof(source_content)='object' AND octet_length(source_content::text)<=27262976)),
  state TEXT NOT NULL CHECK (state IN ('pending','retryable','published','repair')),
  lease_until TIMESTAMPTZ,
  lease_token UUID,
  response JSONB CHECK (response IS NULL OR (jsonb_typeof(response)='object' AND octet_length(response::text)<=2048)),
  created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (workspace_id,key_id,request_id),
  UNIQUE (workspace_id,target_scene_id),
  CHECK (target_scene_id <> source_scene_id),
  CHECK ((state='published') = (response IS NOT NULL)),
  CHECK ((state='published') = (source_content IS NULL)),
  CHECK ((state='pending') = (lease_until IS NOT NULL)),
  CHECK ((state='pending') = (lease_token IS NOT NULL))
);
CREATE INDEX agent_scene_duplicate_requests_pending ON agent_scene_duplicate_requests(state,lease_until) WHERE state='pending';
CREATE INDEX agent_scene_duplicate_requests_repair ON agent_scene_duplicate_requests(updated_at) WHERE state='repair';
ALTER TABLE scene_assets DROP CONSTRAINT scene_assets_principal_check;
ALTER TABLE scene_assets ADD CONSTRAINT scene_assets_principal_check CHECK (
  (uploaded_principal_id IS NULL AND uploaded_principal_type IS NULL) OR
  (uploaded_principal_id IS NOT NULL AND uploaded_principal_type IS NOT NULL AND (
    (uploaded_principal_type='user' AND (uploaded_by IS NULL OR uploaded_principal_id=uploaded_by::text)) OR
    (uploaded_principal_type='public' AND uploaded_by IS NULL AND uploaded_principal_id LIKE 'guest:%' AND length(uploaded_principal_id)>6) OR
    (uploaded_principal_type='agent' AND uploaded_by IS NULL AND uploaded_principal_id ~ '^agent:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')
  ))
);
ALTER TABLE agent_operation_audit DROP CONSTRAINT agent_operation_audit_tool_check;
ALTER TABLE agent_operation_audit ADD CONSTRAINT agent_operation_audit_tool_check CHECK (tool IN ('list_workspaces','get_workspace','get_workspace_policy','duplicate_scene','list_folders','create_folder','rename_folder','move_folder','set_folder_star','list_trashed_folders','trash_folder','restore_folder','list_scenes','search_scenes','list_trashed_scenes','get_scene','create_scene','move_scene','rename_scene','set_scene_star','trash_scene','restore_scene','list_comment_threads','get_comment_thread','create_comment_thread','reply_comment_thread','edit_comment_message','delete_comment_message','set_comment_thread_resolved','generate_diagram','add_elements','patch_elements','delete_elements','get_scene_activity','list_diagram_types','get_diagram_template','validate_diagram','compile_mermaid','export_scene','check_layout'));
