DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM agent_scene_duplicate_requests) OR EXISTS (SELECT 1 FROM agent_operation_audit WHERE tool='duplicate_scene') OR EXISTS (SELECT 1 FROM scene_assets WHERE uploaded_principal_type='agent') THEN
    RAISE EXCEPTION 'agent duplicate receipt, audit or asset exists; preserve migration 000042 or restore a verified backup';
  END IF;
END $$;
ALTER TABLE scene_assets DROP CONSTRAINT scene_assets_principal_check;
ALTER TABLE scene_assets ADD CONSTRAINT scene_assets_principal_check CHECK (
 (uploaded_principal_id IS NULL AND uploaded_principal_type IS NULL) OR
 (uploaded_principal_id IS NOT NULL AND uploaded_principal_type IS NOT NULL AND
 ((uploaded_principal_type='user' AND (uploaded_by IS NULL OR uploaded_principal_id=uploaded_by::text)) OR
 (uploaded_principal_type='public' AND uploaded_by IS NULL AND uploaded_principal_id LIKE 'guest:%' AND length(uploaded_principal_id)>6))));
ALTER TABLE agent_operation_audit DROP CONSTRAINT agent_operation_audit_tool_check;
ALTER TABLE agent_operation_audit ADD CONSTRAINT agent_operation_audit_tool_check CHECK (tool IN ('list_workspaces','get_workspace','get_workspace_policy','list_folders','create_folder','rename_folder','move_folder','set_folder_star','list_trashed_folders','trash_folder','restore_folder','list_scenes','search_scenes','list_trashed_scenes','get_scene','create_scene','move_scene','rename_scene','set_scene_star','trash_scene','restore_scene','list_comment_threads','get_comment_thread','create_comment_thread','reply_comment_thread','edit_comment_message','delete_comment_message','set_comment_thread_resolved','generate_diagram','add_elements','patch_elements','delete_elements','get_scene_activity','list_diagram_types','get_diagram_template','validate_diagram','compile_mermaid','export_scene','check_layout'));
DROP TABLE agent_scene_duplicate_requests;
