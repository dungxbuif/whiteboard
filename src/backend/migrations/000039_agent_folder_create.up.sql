CREATE TABLE agent_folder_create_receipts (
  workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  key_id UUID NOT NULL REFERENCES agent_keys(id) ON DELETE CASCADE,
  request_id UUID NOT NULL,
  payload_hash TEXT NOT NULL CHECK (char_length(payload_hash) = 64),
  response JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id,key_id,request_id)
);
ALTER TABLE agent_operation_audit DROP CONSTRAINT agent_operation_audit_tool_check;
ALTER TABLE agent_operation_audit ADD CONSTRAINT agent_operation_audit_tool_check CHECK (tool IN ('list_workspaces','list_folders','create_folder','rename_folder','move_folder','set_folder_star','list_scenes','search_scenes','list_trashed_scenes','get_scene','create_scene','move_scene','rename_scene','set_scene_star','trash_scene','restore_scene','list_comment_threads','get_comment_thread','create_comment_thread','reply_comment_thread','edit_comment_message','delete_comment_message','set_comment_thread_resolved','generate_diagram','add_elements','patch_elements','delete_elements','get_scene_activity','list_diagram_types','get_diagram_template','validate_diagram','compile_mermaid','export_scene','check_layout'));
