ALTER TABLE folders ADD COLUMN cascade_delete_version SMALLINT NOT NULL DEFAULT 0 CHECK (cascade_delete_version IN (0,1));
CREATE FUNCTION guard_folder_cascade_restore() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.cascade_delete_version=1 AND OLD.deleted_at IS NOT NULL AND NEW.deleted_at IS NULL
     AND COALESCE(current_setting('whiteboard.safe_folder_restore',true),'') <> '1' THEN
    RAISE EXCEPTION 'provenance-backed folder restore requires selective restore path';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER guard_folder_cascade_restore_before_update BEFORE UPDATE OF deleted_at ON folders
  FOR EACH ROW EXECUTE FUNCTION guard_folder_cascade_restore();
ALTER TABLE agent_operation_audit DROP CONSTRAINT agent_operation_audit_tool_check;
ALTER TABLE agent_operation_audit ADD CONSTRAINT agent_operation_audit_tool_check CHECK (tool IN ('list_workspaces','list_folders','create_folder','rename_folder','move_folder','set_folder_star','list_trashed_folders','trash_folder','restore_folder','list_scenes','search_scenes','list_trashed_scenes','get_scene','create_scene','move_scene','rename_scene','set_scene_star','trash_scene','restore_scene','list_comment_threads','get_comment_thread','create_comment_thread','reply_comment_thread','edit_comment_message','delete_comment_message','set_comment_thread_resolved','generate_diagram','add_elements','patch_elements','delete_elements','get_scene_activity','list_diagram_types','get_diagram_template','validate_diagram','compile_mermaid','export_scene','check_layout'));
