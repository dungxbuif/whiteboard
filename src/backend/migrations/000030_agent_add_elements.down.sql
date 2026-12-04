DO $$
BEGIN
 IF EXISTS (SELECT 1 FROM agent_operation_audit WHERE tool = 'add_elements') THEN
  RAISE EXCEPTION 'Cannot remove add_elements audit constraint while audit rows exist';
 END IF;
END $$;
ALTER TABLE agent_operation_audit DROP CONSTRAINT agent_operation_audit_tool_check;
ALTER TABLE agent_operation_audit ADD CONSTRAINT agent_operation_audit_tool_check CHECK (tool IN ('list_workspaces','list_scenes','get_scene','create_scene','generate_diagram','patch_elements','delete_elements','get_scene_activity','list_diagram_types','get_diagram_template','validate_diagram','compile_mermaid','export_scene'));
