DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM agent_share_link_create_receipts) OR EXISTS (SELECT 1 FROM agent_operation_audit WHERE tool IN ('list_share_links','create_share_link','revoke_share_link')) THEN
  RAISE EXCEPTION 'cannot downgrade agent share links with existing receipts or audit';
 END IF;
END $$;
DROP TABLE agent_share_link_create_receipts;
ALTER TABLE agent_operation_audit DROP CONSTRAINT agent_operation_audit_tool_check;
ALTER TABLE agent_operation_audit ADD CONSTRAINT agent_operation_audit_tool_check CHECK (tool IN ('list_workspaces','get_workspace','get_workspace_policy','list_collections','get_collection','create_collection','update_collection','delete_collection','add_scene_to_collection','remove_scene_from_collection','reorder_collection_scenes','duplicate_scene','list_folders','create_folder','rename_folder','move_folder','set_folder_star','list_trashed_folders','trash_folder','restore_folder','list_scenes','search_scenes','search_scene_content','list_trashed_scenes','get_scene','create_scene','move_scene','rename_scene','set_scene_star','trash_scene','restore_scene','list_comment_threads','get_comment_thread','create_comment_thread','reply_comment_thread','edit_comment_message','delete_comment_message','set_comment_thread_resolved','generate_diagram','add_elements','patch_elements','delete_elements','create_chart','create_table','reorder_presentation','get_scene_activity','list_diagram_types','get_diagram_template','validate_diagram','compile_mermaid','export_scene','check_layout'));
