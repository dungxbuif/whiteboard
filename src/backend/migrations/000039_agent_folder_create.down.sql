DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM agent_folder_create_receipts) OR EXISTS (SELECT 1 FROM agent_operation_audit WHERE tool='create_folder') THEN
    RAISE EXCEPTION 'agent folder creation records exist; preserve migration 000039 or restore a verified backup';
  END IF;
END $$;
ALTER TABLE agent_operation_audit DROP CONSTRAINT agent_operation_audit_tool_check;
ALTER TABLE agent_operation_audit ADD CONSTRAINT agent_operation_audit_tool_check CHECK (tool IN ('list_workspaces','list_folders','rename_folder','move_folder','set_folder_star','list_scenes','search_scenes','list_trashed_scenes','get_scene','create_scene','move_scene','rename_scene','set_scene_star','trash_scene','restore_scene','list_comment_threads','get_comment_thread','create_comment_thread','reply_comment_thread','edit_comment_message','delete_comment_message','set_comment_thread_resolved','generate_diagram','add_elements','patch_elements','delete_elements','get_scene_activity','list_diagram_types','get_diagram_template','validate_diagram','compile_mermaid','export_scene','check_layout'));
DROP TABLE agent_folder_create_receipts;
