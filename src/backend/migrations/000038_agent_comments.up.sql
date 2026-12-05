ALTER TABLE comment_threads DROP CONSTRAINT comment_threads_creator_kind_check;
ALTER TABLE comment_threads ADD CONSTRAINT comment_threads_creator_kind_check CHECK (creator_kind IN ('user','public','agent'));
ALTER TABLE comments DROP CONSTRAINT comments_author_kind_check;
ALTER TABLE comments ADD CONSTRAINT comments_author_kind_check CHECK (author_kind IN ('user','public','agent'));
ALTER TABLE agent_operation_audit DROP CONSTRAINT agent_operation_audit_tool_check;
ALTER TABLE agent_operation_audit ADD CONSTRAINT agent_operation_audit_tool_check CHECK (tool IN ('list_workspaces','list_folders','rename_folder','move_folder','set_folder_star','list_scenes','search_scenes','list_trashed_scenes','get_scene','create_scene','move_scene','rename_scene','set_scene_star','trash_scene','restore_scene','list_comment_threads','get_comment_thread','create_comment_thread','reply_comment_thread','edit_comment_message','delete_comment_message','set_comment_thread_resolved','generate_diagram','add_elements','patch_elements','delete_elements','get_scene_activity','list_diagram_types','get_diagram_template','validate_diagram','compile_mermaid','export_scene','check_layout'));
